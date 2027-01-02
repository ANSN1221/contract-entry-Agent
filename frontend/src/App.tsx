import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock3,
  Command,
  FileText,
  FlaskConical,
  KeyRound,
  LoaderCircle,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
} from 'lucide-react'
import { Toaster, toast } from 'sonner'
import { api, ApiError, getToken, setToken as persistToken, subscribeEvents } from './api'
import type { RunOutcome, Task, TaskDetail, TaskStatus } from './types'
import { STATUS_LABELS } from './types'
import type { EventLine } from './types'
import type { StreamStatus } from './components/ConnectionBadge'
import { ConnectionBadge } from './components/ConnectionBadge'
import { CommandPalette, type CommandItem } from './components/CommandPalette'
import { NewTaskForm, SAMPLE_TASK } from './components/NewTaskForm'
import { Sidebar, type StatusFilter } from './components/Sidebar'
import { TaskDetailPanel } from './components/TaskDetailPanel'
import { TokenDialog } from './components/TokenDialog'
import { Welcome } from './components/Welcome'
import { formatClock, shortId } from './utils'

type Theme = 'dark' | 'light'
type NoticeKind = 'info' | 'error' | 'success'

const TERMINAL_STATUSES = ['done', 'failed', 'blocked']
const TERMINAL_EVENTS = ['task.done', 'task.failed', 'task.confirmed']
const REFRESH_EVENTS = [
  'task.await_confirm',
  'task.done',
  'task.failed',
  'task.confirmed',
]

export default function App() {
  const [tokenValue, setTokenValue] = useState(getToken())
  const [tasks, setTasks] = useState<Task[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<TaskDetail | null>(null)
  const [events, setEvents] = useState<EventLine[]>([])
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  )
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('contract-agent-sidebar') === 'collapsed',
  )
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [newTaskOpen, setNewTaskOpen] = useState(false)
  const [tokenOpen, setTokenOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [streamEpoch, setStreamEpoch] = useState(0)
  const [connection, setConnection] = useState<StreamStatus>('offline')
  const authPrompted = useRef(false)
  const selectedIdRef = useRef<string | null>(selectedId)

  const notify = useCallback((kind: NoticeKind, text: string) => {
    if (kind === 'error') toast.error(text)
    else if (kind === 'success') toast.success(text)
    else toast.info(text)
  }, [])

  const selectTask = useCallback((id: string | null) => {
    selectedIdRef.current = id
    setSelectedId(id)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('contract-agent-theme', theme)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#111111' : '#ffffff')
  }, [theme])

  useEffect(() => {
    localStorage.setItem('contract-agent-sidebar', sidebarCollapsed ? 'collapsed' : 'expanded')
  }, [sidebarCollapsed])

  useEffect(() => {
    const onAuthRequired = () => {
      if (!authPrompted.current) {
        authPrompted.current = true
        setTokenOpen(true)
      }
    }
    window.addEventListener('contract-auth-required', onAuthRequired)
    return () => window.removeEventListener('contract-auth-required', onAuthRequired)
  }, [])

  const loadTasks = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true)
      else setLoading(true)
      try {
        const all: Task[] = []
        const pageSize = 100
        let total = 0
        // 后端单页上限 100；逐页拉全，避免侧栏计数/筛选只覆盖最近 100 个任务
        for (let page = 0; page < 50; page += 1) {
          const list = await api.listTasks({ offset: page * pageSize, limit: pageSize })
          total = list.total
          all.push(...list.items)
          if (list.items.length < pageSize || all.length >= total) break
        }
        setTasks(all)
        setTotalCount(total)
      } catch (error) {
        notify('error', describe(error))
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [notify],
  )

  useEffect(() => {
    void loadTasks(false)
  }, [loadTasks])

  const filteredTasks = useMemo(
    () => (statusFilter ? tasks.filter((task) => task.status === statusFilter) : tasks),
    [tasks, statusFilter],
  )

  const counts = useMemo(() => {
    const result: Record<string, number> = {}
    for (const task of tasks) result[task.status] = (result[task.status] ?? 0) + 1
    return result
  }, [tasks])

  // 筛选条件变化后，保证选中的任务仍在可见列表中
  useEffect(() => {
    if (filteredTasks.length === 0) {
      selectTask(null)
      return
    }
    const current = selectedIdRef.current
    if (!current || !filteredTasks.some((task) => task.id === current)) {
      selectTask(filteredTasks[0].id)
    }
  }, [filteredTasks, selectTask])

  const refreshDetail = useCallback(
    async (taskId: string) => {
      try {
        const fresh = await api.getTask(taskId)
        // 请求返回时用户可能已切到别的任务，别把旧任务详情写进当前视图
        setDetail((current) => (selectedIdRef.current === taskId ? fresh : current))
        return fresh
      } catch (error) {
        notify('error', describe(error))
        return null
      }
    },
    [notify],
  )

  // 切换任务时：拉详情 + 建立可续传的 SSE 连接
  useEffect(() => {
    if (!selectedId) {
      setDetail(null)
      setEvents([])
      setConnection('offline')
      return
    }

    let disposed = false
    let stopStream: (() => void) | null = null
    let retryTimer: number | null = null
    let retryCount = 0
    let lastEventId = 0
    let terminal = false

    setEvents([])
    setDetail((current) => (current && current.id === selectedId ? current : null))
    setConnection('connecting')

    const refreshFromStream = () => {
      void api
        .getTask(selectedId)
        .then((fresh) => {
          if (disposed || selectedIdRef.current !== selectedId) return
          setDetail(fresh)
          if (TERMINAL_STATUSES.includes(fresh.status)) {
            terminal = true
            if (retryTimer != null) {
              window.clearTimeout(retryTimer)
              retryTimer = null
            }
            stopStream?.()
            stopStream = null
            setConnection('ended')
          }
        })
        .catch(() => undefined)
      void loadTasks(true)
    }

    const connect = () => {
      if (disposed) return
      stopStream = subscribeEvents(selectedId, lastEventId, {
        onOpen: () => {
          if (disposed) return
          retryCount = 0
          setConnection('live')
        },
        onEvent: (event) => {
          if (disposed) return
          if (Number.isFinite(event.id) && event.id > lastEventId) lastEventId = event.id
          if (TERMINAL_EVENTS.includes(event.type)) terminal = true
          const at = formatClock(new Date().toISOString())
          setEvents((prev) =>
            prev.some((item) => item.id === event.id) ? prev : [...prev, { ...event, at }],
          )
          if (REFRESH_EVENTS.includes(event.type)) refreshFromStream()
        },
        onError: () => {
          stopStream = null
          if (disposed) return
          if (terminal) {
            setConnection('ended')
            return
          }
          retryCount += 1
          setConnection('reconnecting')
          const delay = Math.min(1000 * 2 ** (retryCount - 1), 8000)
          retryTimer = window.setTimeout(() => {
            retryTimer = null
            connect()
          }, delay)
        },
      })
    }

    void api
      .getTask(selectedId)
      .then((fresh) => {
        if (disposed || selectedIdRef.current !== selectedId) return
        setDetail(fresh)
        terminal = TERMINAL_STATUSES.includes(fresh.status)
        setConnection('connecting')
        connect()
      })
      .catch((error) => {
        if (disposed) return
        setConnection('offline')
        notify('error', describe(error))
      })

    return () => {
      disposed = true
      if (retryTimer != null) window.clearTimeout(retryTimer)
      stopStream?.()
    }
  }, [selectedId, streamEpoch, loadTasks, notify])

  const selectedTask = useMemo(
    () => tasks.find((task) => task.id === selectedId) ?? null,
    [tasks, selectedId],
  )

  const currentDetail = detail && detail.id === selectedId ? detail : null
  const selectedTerminal = currentDetail ? TERMINAL_STATUSES.includes(currentDetail.status) : false

  const handleRefresh = useCallback(() => {
    void loadTasks(false)
    setStreamEpoch((epoch) => epoch + 1)
  }, [loadTasks])

  const handleSelectTask = useCallback(
    (id: string) => {
      selectTask(id)
    },
    [selectTask],
  )

  const handleSaveToken = useCallback(
    (value: string) => {
      persistToken(value)
      setTokenValue(value)
      authPrompted.current = false
      setTokenOpen(false)
      notify('success', value ? '凭证已保存到本地' : '凭证已清除')
      void loadTasks(true)
      setStreamEpoch((epoch) => epoch + 1)
    },
    [loadTasks, notify],
  )

  async function handleCreate(payload: {
    original_filename: string
    file_sha256: string
    file_path: string
  }): Promise<boolean> {
    setBusy(true)
    try {
      const created = (await api.createTask(payload)) as Task
      await loadTasks(true)
      setStatusFilter('')
      selectTask(created.id)
      notify('success', '任务已创建，点右上角「开始抽取」运行 Agent')
      return true
    } catch (error) {
      notify('error', describe(error))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function handleRun(taskId: string) {
    setBusy(true)
    notify('info', 'Agent 正在抽取与校验，通常需要 5~15 秒…')
    try {
      const outcome: RunOutcome = await api.runTask(taskId)
      const tokens = Object.values(outcome.tokens ?? {}).reduce((sum, value) => sum + value, 0)
      const statusLabel = STATUS_LABELS[outcome.status as TaskStatus] ?? outcome.status
      notify(
        'success',
        `执行完成：${statusLabel} · 轮次 ${outcome.rounds} · token ${tokens}`,
      )
      await Promise.all([refreshDetail(taskId), loadTasks(true)])
    } catch (error) {
      notify('error', describe(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleConfirm(
    taskId: string,
    token: string,
    fields: Array<{ field_key: string; value: string | null }>,
  ) {
    setBusy(true)
    try {
      await api.confirm(taskId, { confirm_token: token, fields })
      notify('success', '已确认并写库')
      await Promise.all([refreshDetail(taskId), loadTasks(true)])
    } catch (error) {
      notify('error', describe(error))
    } finally {
      setBusy(false)
    }
  }

  function toggleTheme() {
    setTheme((value) => (value === 'dark' ? 'light' : 'dark'))
  }

  // 全局快捷键：⌘K / Ctrl+K 命令面板，N 新建任务
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing =
        target &&
        (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
        return
      }
      if (typing || newTaskOpen || tokenOpen || paletteOpen) return
      if (event.key.toLowerCase() === 'n') {
        event.preventDefault()
        setNewTaskOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [newTaskOpen, tokenOpen, paletteOpen])

  const commands = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = [
      {
        id: 'new-task',
        group: '操作',
        label: '新建合同任务',
        hint: 'N',
        icon: <Plus size={15} />,
        run: () => setNewTaskOpen(true),
      },
      {
        id: 'sample-task',
        group: '操作',
        label: '一键创建示例合同任务',
        icon: <FlaskConical size={15} />,
        run: () => void handleCreate(SAMPLE_TASK),
      },
      {
        id: 'refresh',
        group: '操作',
        label: '刷新工作区',
        hint: '同步任务与事件流',
        icon: <RefreshCw size={15} />,
        run: handleRefresh,
      },
      {
        id: 'toggle-theme',
        group: '操作',
        label: theme === 'dark' ? '切换到浅色主题' : '切换到深色主题',
        icon: theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />,
        run: toggleTheme,
      },
      {
        id: 'token',
        group: '操作',
        label: '设置访问凭证',
        icon: <KeyRound size={15} />,
        run: () => setTokenOpen(true),
      },
    ]
    const filterCommands: CommandItem[] = [
      { value: '' as StatusFilter, label: '全部任务', icon: <FileText size={15} /> },
      { value: 'await_confirm' as StatusFilter, label: '待确认任务', icon: <CircleAlert size={15} /> },
      { value: 'running' as StatusFilter, label: '执行中任务', icon: <LoaderCircle size={15} /> },
      { value: 'done' as StatusFilter, label: '已完成任务', icon: <CheckCircle2 size={15} /> },
      { value: 'failed' as StatusFilter, label: '已失败任务', icon: <AlertCircle size={15} /> },
    ].map((item) => ({
      id: `filter-${item.value || 'all'}`,
      group: '筛选',
      label: `筛选：${item.label}`,
      hint: `${item.value ? (counts[item.value] ?? 0) : totalCount} 个`,
      icon: item.icon,
      run: () => setStatusFilter(item.value),
    }))
    const taskCommands: CommandItem[] = tasks.slice(0, 40).map((task) => ({
      id: `task-${task.id}`,
      group: '任务',
      label: task.original_filename,
      hint: `${STATUS_LABELS[task.status] ?? task.status} · #${shortId(task.id, 6)}`,
      keywords: `${task.id} ${task.file_path}`,
      icon: <FileText size={15} />,
      run: () => {
        setStatusFilter('')
        selectTask(task.id)
      },
    }))
    return [...actions, ...filterCommands, ...taskCommands]
    // handleCreate/toggleTheme 每次渲染重建即可，不需要列进依赖而引入闭包陈旧
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, counts, totalCount, tasks, handleRefresh, selectTask])

  return (
    <div className={`app-shell ${sidebarCollapsed ? 'sidebar-is-collapsed' : ''}`}>
      <Sidebar
        tasks={filteredTasks}
        totalCount={totalCount}
        counts={counts}
        filter={statusFilter}
        selectedId={selectedId}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        loading={loading}
        hasToken={Boolean(tokenValue)}
        onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onFilterChange={setStatusFilter}
        onSelectTask={handleSelectTask}
        onNewTask={() => {
          setMobileSidebarOpen(false)
          setNewTaskOpen(true)
        }}
        onOpenToken={() => {
          setMobileSidebarOpen(false)
          setTokenOpen(true)
        }}
      />
      {mobileSidebarOpen && (
        <button
          className="sidebar-scrim"
          aria-label="关闭侧栏遮罩"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-btn mobile-menu-btn"
              aria-label="打开侧栏"
              onClick={() => setMobileSidebarOpen(true)}
            >
              <Menu size={17} />
            </button>
            <div className="breadcrumb">
              <span className="breadcrumb-root">
                <Command size={13} />
                合同录入
              </span>
              <ChevronRight size={13} className="breadcrumb-sep" />
              <span className="breadcrumb-current">
                {currentDetail?.original_filename ??
                  selectedTask?.original_filename ??
                  'Agent 工作台'}
              </span>
            </div>
          </div>

          <div className="topbar-center">
            <button className="command-trigger" onClick={() => setPaletteOpen(true)}>
              <Search size={14} />
              <span>搜索任务与命令</span>
              <kbd>⌘ K</kbd>
            </button>
          </div>

          <div className="topbar-right">
            {currentDetail ? (
              selectedTerminal ? (
                <span className="connection-badge conn-idle">
                  <CheckCircle2 size={12} />
                  任务已结束
                </span>
              ) : (
                <ConnectionBadge status={connection} />
              )
            ) : (
              <span className="connection-badge conn-idle">
                <Clock3 size={12} />
                工作区
              </span>
            )}
            <button
              className="icon-btn"
              title="刷新工作区"
              aria-label="刷新工作区"
              onClick={handleRefresh}
            >
              <RefreshCw size={15} className={refreshing || loading ? 'spin' : undefined} />
            </button>
            <button
              className="icon-btn"
              title={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
              aria-label="切换主题"
              onClick={toggleTheme}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              className="icon-btn"
              title="访问凭证"
              aria-label="访问凭证"
              onClick={() => setTokenOpen(true)}
            >
              <KeyRound size={15} />
            </button>
          </div>
        </header>

        <main className={`workspace-main ${currentDetail ? 'has-detail' : ''}`}>
          {loading && tasks.length === 0 ? (
            <div className="workspace-loading">
              <LoaderCircle size={20} className="spin" />
              <span>正在加载工作区…</span>
            </div>
          ) : currentDetail ? (
            <TaskDetailPanel
              task={currentDetail}
              events={events}
              connection={connection}
              busy={busy}
              onRun={() => void handleRun(currentDetail.id)}
              onConfirm={(token, fields) => void handleConfirm(currentDetail.id, token, fields)}
            />
          ) : (
            <Welcome
              hasTasks={tasks.length > 0 || totalCount > 0}
              busy={busy}
              onNewTask={() => setNewTaskOpen(true)}
              onCreateSample={() => void handleCreate(SAMPLE_TASK)}
              onShowPending={() => setStatusFilter('await_confirm')}
              onResetFilter={() => setStatusFilter('')}
            />
          )}
        </main>
      </div>

      <NewTaskForm
        open={newTaskOpen}
        disabled={busy}
        onClose={() => setNewTaskOpen(false)}
        onSubmit={handleCreate}
      />
      <TokenDialog
        open={tokenOpen}
        current={tokenValue}
        onClose={() => setTokenOpen(false)}
        onSave={handleSaveToken}
      />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        commands={commands}
      />
      <Toaster theme={theme} position="bottom-right" closeButton richColors={false} />
    </div>
  )
}

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    return `${error.code ?? error.status}：${error.message}`
  }
  return error instanceof Error ? error.message : String(error)
}
