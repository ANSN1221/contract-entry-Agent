import {
  Ban,
  CheckCircle2,
  CircleAlert,
  Clock3,
  FileCheck2,
  KeyRound,
  LayoutList,
  LoaderCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react'
import type { ComponentType } from 'react'
import type { Task, TaskStatus } from '../types'
import { STATUS_LABELS } from '../types'
import { formatCompactTime, shortId } from '../utils'

export type StatusFilter = '' | TaskStatus

interface Props {
  tasks: Task[]
  totalCount: number
  counts: Record<string, number>
  filter: StatusFilter
  selectedId: string | null
  collapsed: boolean
  mobileOpen: boolean
  loading: boolean
  hasToken: boolean
  onToggleCollapse: () => void
  onCloseMobile: () => void
  onFilterChange: (filter: StatusFilter) => void
  onSelectTask: (id: string) => void
  onNewTask: () => void
  onOpenToken: () => void
}

const FILTERS: Array<{
  value: StatusFilter
  label: string
  icon: ComponentType<{ size?: number | string; className?: string }>
}> = [
  { value: '', label: '全部任务', icon: LayoutList },
  { value: 'pending', label: '待处理', icon: Clock3 },
  { value: 'running', label: '执行中', icon: LoaderCircle },
  { value: 'await_confirm', label: '待确认', icon: CircleAlert },
  { value: 'done', label: '已完成', icon: CheckCircle2 },
  { value: 'failed', label: '已失败', icon: XCircle },
  { value: 'blocked', label: '已阻塞', icon: Ban },
]

const DOT_CLASS: Record<TaskStatus, string> = {
  pending: 'dot-pending',
  running: 'dot-running',
  await_confirm: 'dot-await',
  done: 'dot-done',
  failed: 'dot-failed',
  blocked: 'dot-blocked',
}

export function Sidebar({
  tasks,
  totalCount,
  counts,
  filter,
  selectedId,
  collapsed,
  mobileOpen,
  loading,
  hasToken,
  onToggleCollapse,
  onCloseMobile,
  onFilterChange,
  onSelectTask,
  onNewTask,
  onOpenToken,
}: Props) {
  return (
    <aside
      className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
      aria-label="工作区导航"
    >
      <div className="sidebar-head">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <FileCheck2 size={17} strokeWidth={1.8} />
          </span>
          <div className="brand-copy sidebar-copy">
            <strong>Contract Entry</strong>
            <span>AGENT WORKSPACE</span>
          </div>
        </div>
        <button
          className="icon-btn sidebar-collapse-btn"
          title={collapsed ? '展开侧栏' : '收起侧栏'}
          aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
          onClick={onToggleCollapse}
        >
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </button>
        <button
          className="icon-btn sidebar-mobile-close"
          aria-label="关闭侧栏"
          onClick={onCloseMobile}
        >
          <X size={16} />
        </button>
      </div>

      <button
        className="new-task-btn"
        onClick={onNewTask}
        title="新建合同任务 (N)"
      >
        <Plus size={15} />
        <span className="sidebar-copy">新建合同任务</span>
        <kbd className="sidebar-copy new-task-kbd">N</kbd>
      </button>

      <div className="sidebar-scroll">
        <div className="sidebar-section-label sidebar-copy">工作区</div>
        <nav className="filter-nav" aria-label="状态筛选">
          {FILTERS.map((item) => {
            const FilterIcon = item.icon
            const count = item.value === '' ? totalCount : (counts[item.value] ?? 0)
            const active = filter === item.value
            const running = item.value === 'running' && count > 0
            return (
              <button
                key={item.value || 'all'}
                className={`filter-item ${active ? 'active' : ''}`}
                title={`${item.label} · ${count}`}
                onClick={() => {
                  onFilterChange(item.value)
                  onCloseMobile()
                }}
              >
                <FilterIcon size={14} className={running ? 'spin-slow' : undefined} />
                <span className="sidebar-copy">{item.label}</span>
                <span className={`filter-count sidebar-copy ${active ? 'active' : ''}`}>
                  {count}
                </span>
              </button>
            )
          })}
        </nav>

        <div className="sidebar-section-head sidebar-copy">
          <span className="sidebar-section-label">任务</span>
          <span className="sidebar-count">{tasks.length}</span>
        </div>

        <ul className="task-list">
          {tasks.map((task) => {
            const selected = task.id === selectedId
            return (
              <li key={task.id}>
                <button
                  className={`task-row ${selected ? 'selected' : ''}`}
                  onClick={() => {
                    onSelectTask(task.id)
                    onCloseMobile()
                  }}
                  title={`${task.original_filename} · ${STATUS_LABELS[task.status] ?? task.status}`}
                >
                  <span className={`status-dot ${DOT_CLASS[task.status] ?? 'dot-pending'}`} />
                  <span className="task-row-body sidebar-copy">
                    <span className="task-title">{task.original_filename}</span>
                    <span className="task-meta">
                      <span className={`status-text status-text-${task.status}`}>
                        {STATUS_LABELS[task.status] ?? task.status}
                      </span>
                      <span className="meta-sep">·</span>
                      <span className="mono">{shortId(task.id, 6)}</span>
                      <span className="meta-sep">·</span>
                      <span>{formatCompactTime(task.updated_at)}</span>
                    </span>
                  </span>
                  <span className="task-indicator sidebar-copy" aria-hidden="true" />
                </button>
              </li>
            )
          })}
          {!loading && tasks.length === 0 && (
            <li className="task-list-empty sidebar-copy">
              <span>没有符合条件的任务</span>
              {filter && (
                <button className="link-btn" onClick={() => onFilterChange('')}>
                  查看全部
                </button>
              )}
            </li>
          )}
          {loading && tasks.length === 0 && (
            <li className="task-list-empty sidebar-copy">
              <LoaderCircle size={13} className="spin" />
              <span>正在加载任务…</span>
            </li>
          )}
        </ul>
      </div>

      <div className="sidebar-footer">
        <button
          className="sidebar-footer-btn"
          onClick={onOpenToken}
          title="设置访问凭证"
        >
          {hasToken ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
          <span className="sidebar-copy">
            <strong>访问凭证</strong>
            <small>{hasToken ? '已保存在本地' : '未设置'}</small>
          </span>
          <KeyRound size={13} className="sidebar-copy footer-trailing" />
        </button>
      </div>
    </aside>
  )
}
