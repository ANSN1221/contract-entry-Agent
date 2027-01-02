import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCheck,
  CircleDashed,
  Copy,
  FileSearch,
  FileText,
  Info,
  LoaderCircle,
  Lock,
  PencilLine,
  Play,
  Quote,
  RotateCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Sparkles,
  Table2,
  X,
} from 'lucide-react'
import type { EventLine, TaskDetail, TaskField } from '../types'
import { FIELD_LABELS, STATUS_LABELS } from '../types'
import { copyText, shortId } from '../utils'
import { ActivityRail } from './ActivityRail'
import type { StreamStatus } from './ConnectionBadge'

interface Props {
  task: TaskDetail
  events: EventLine[]
  connection: StreamStatus
  busy: boolean
  onRun: () => void
  onConfirm: (
    token: string,
    fields: Array<{ field_key: string; value: string | null }>,
  ) => void
}

type StepState = 'done' | 'active' | 'warn' | 'todo'

const TERMINAL_STATUSES = ['done', 'failed', 'blocked']

function isFlagged(field: TaskField): boolean {
  return field.needs_review || field.verified === false
}

function safeConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim()
}

export function TaskDetailPanel({ task, events, connection, busy, onRun, onConfirm }: Props) {
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [query, setQuery] = useState('')
  const [onlyReview, setOnlyReview] = useState(false)
  const [copiedId, setCopiedId] = useState(false)

  const fieldsSignature = useMemo(
    () => task.fields.map((field) => `${field.field_key}\u0000${field.value ?? ''}`).join('\u0001'),
    [task.fields],
  )

  useEffect(() => {
    const next: Record<string, string> = {}
    for (const field of task.fields) {
      next[field.field_key] = field.value ?? ''
    }
    setDraft(next)
    setQuery('')
    setOnlyReview(false)
    // 同一任务刷新但字段值未变时保留未提交编辑；字段值变了才重建草稿
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id, fieldsSignature])

  const orderedFields = useMemo(() => {
    const order = new Map(Object.keys(FIELD_LABELS).map((key, index) => [key, index]))
    return [...task.fields].sort(
      (a, b) => (order.get(a.field_key) ?? 999) - (order.get(b.field_key) ?? 999),
    )
  }, [task.fields])

  const pending = useMemo(() => orderedFields.filter(isFlagged), [orderedFields])

  const changedKeys = useMemo(
    () =>
      new Set(
        orderedFields
          .filter((field) => normalize(draft[field.field_key]) !== normalize(field.value))
          .map((field) => field.field_key),
      ),
    [orderedFields, draft],
  )

  const filteredFields = useMemo(() => {
    const q = query.trim().toLowerCase()
    return orderedFields.filter((field) => {
      if (onlyReview && !isFlagged(field)) return false
      if (!q) return true
      const haystack = [
        FIELD_LABELS[field.field_key] ?? '',
        field.field_key,
        field.value ?? '',
        field.evidence ?? '',
        field.verify_note ?? '',
        field.source_clause_id ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [orderedFields, query, onlyReview])

  const runnable = ['pending', 'await_confirm'].includes(task.status)
  const terminal = TERMINAL_STATUSES.includes(task.status)
  const canConfirm = task.status === 'await_confirm' && Boolean(task.confirm_token)

  const avgConfidence = useMemo(() => {
    if (task.fields.length === 0) return null
    return (
      task.fields.reduce((sum, field) => sum + safeConfidence(field.confidence), 0) /
      task.fields.length
    )
  }, [task.fields])

  const verifiedCount = useMemo(
    () => task.fields.filter((field) => field.verified === true).length,
    [task.fields],
  )

  const steps: Array<{ key: string; title: string; desc: string; state: StepState }> = [
    {
      key: 'intake',
      title: '文件登记',
      desc: '任务已创建',
      state: 'done',
    },
    {
      key: 'extract',
      title: '抽取与校验',
      desc:
        task.status === 'pending'
          ? '等待 Agent 执行'
          : task.status === 'running'
            ? '检索 · 抽取 · 证据校验中'
            : task.status === 'failed'
              ? '执行失败'
              : task.status === 'blocked'
                ? '缺少关键信息'
                : '字段抽取与证据校验完成',
      state:
        task.status === 'pending'
          ? 'todo'
          : task.status === 'running'
            ? 'active'
            : task.status === 'failed' || task.status === 'blocked'
              ? 'warn'
              : 'done',
    },
    {
      key: 'confirm',
      title: '人工确认',
      desc:
        task.status === 'await_confirm'
          ? `${pending.length} 个字段待复核`
          : task.status === 'done'
            ? '已完成人工签字'
            : task.status === 'blocked'
              ? '已转人工处理'
              : '等待抽取结果',
      state:
        task.status === 'await_confirm'
          ? 'active'
          : task.status === 'done'
            ? 'done'
            : task.status === 'blocked'
              ? 'warn'
              : 'todo',
    },
    {
      key: 'write',
      title: '写入数据库',
      desc: task.status === 'done' ? '已落库，只读' : '等待确认后写库',
      state: task.status === 'done' ? 'done' : task.status === 'failed' ? 'warn' : 'todo',
    },
  ]

  function submitConfirm() {
    if (!task.confirm_token) return
    const changes = orderedFields
      .filter((field) => changedKeys.has(field.field_key))
      .map((field) => {
        const value = normalize(draft[field.field_key])
        return { field_key: field.field_key, value: value || null }
      })
    onConfirm(task.confirm_token, changes)
  }

  const runLabel =
    task.status === 'await_confirm'
      ? '重新抽取'
      : task.status === 'running'
        ? '执行中…'
        : '开始抽取'

  return (
    <div className="detail">
      <header className="task-hero">
        <div className="task-hero-main">
          <div className="eyebrow">
            <span className="eyebrow-chip">
              <FileText size={11} />
              CONTRACT TASK
            </span>
            <span className="mono eyebrow-id">#{shortId(task.id, 8)}</span>
            <button
              className="copy-btn"
              title={copiedId ? '已复制' : '复制任务 ID'}
              aria-label="复制任务 ID"
              onClick={async () => {
                if (await copyText(task.id)) {
                  setCopiedId(true)
                  window.setTimeout(() => setCopiedId(false), 1500)
                }
              }}
            >
              {copiedId ? <Check size={12} /> : <Copy size={12} />}
            </button>
          </div>
          <h1 className="task-hero-title">{task.original_filename}</h1>
          <div className="task-hero-meta">
            <span className={`status-pill status-pill-${task.status}`}>
              <span className="status-pill-dot" />
              {STATUS_LABELS[task.status] ?? task.status}
            </span>
            <span className="meta-item">
              <span className="meta-k">版本</span> v{task.version}
            </span>
            <span className="meta-item">
              <span className="meta-k">轮次</span> {task.round_count}
            </span>
            <span className="meta-item">
              <span className="meta-k">尝试</span> {task.attempt}
            </span>
          </div>
        </div>

        <div className="task-hero-actions">
          {!terminal && (
            <button className="btn btn-primary btn-lg" disabled={busy || !runnable} onClick={onRun}>
              {busy || task.status === 'running' ? (
                <LoaderCircle size={15} className="spin" />
              ) : task.status === 'await_confirm' ? (
                <RotateCw size={15} />
              ) : (
                <Play size={15} />
              )}
              {busy ? '执行中…' : runLabel}
            </button>
          )}
          {terminal && (
            <span className="readonly-pill">
              <Lock size={12} />
              只读
            </span>
          )}
        </div>
      </header>

      {task.error_code && (
        <div className="alert-banner" role="alert">
          <ShieldX size={16} />
          <div>
            <strong>执行出错 · {task.error_code}</strong>
            <p>{task.blocked_reason || '任务未成功完成，请查看右侧活动流与审计链。'}</p>
          </div>
        </div>
      )}

      <ol className="pipeline" aria-label="任务进度">
        {steps.map((step, index) => (
          <li key={step.key} className={`pipeline-step step-${step.state}`}>
            <span className="step-node">
              {step.state === 'done' ? (
                <Check size={13} />
              ) : step.state === 'active' ? (
                <LoaderCircle size={13} className="spin" />
              ) : step.state === 'warn' ? (
                <AlertTriangle size={13} />
              ) : (
                <span>{index + 1}</span>
              )}
            </span>
            <span className="step-copy">
              <strong>{step.title}</strong>
              <small>{step.desc}</small>
            </span>
            {index < steps.length - 1 && <ArrowRight size={13} className="step-arrow" />}
          </li>
        ))}
      </ol>

      <div className="detail-grid">
        <div className="detail-main">
          <section className="stat-grid" aria-label="抽取概览">
            <div className="stat-card">
              <span className="stat-label">字段总数</span>
              <strong className="stat-value">{task.fields.length}</strong>
              <span className="stat-hint">已抽取标准字段</span>
            </div>
            <div className={`stat-card ${pending.length > 0 ? 'stat-warn' : 'stat-ok'}`}>
              <span className="stat-label">待复核</span>
              <strong className="stat-value">{pending.length}</strong>
              <span className="stat-hint">{pending.length > 0 ? '需人工核对后确认' : '全部通过校验'}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">平均置信度</span>
              <strong className="stat-value">
                {avgConfidence === null ? '—' : avgConfidence.toFixed(2)}
              </strong>
              <span className="confidence-track stat-track" aria-hidden="true">
                <i style={{ width: `${(avgConfidence ?? 0) * 100}%` }} />
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">证据已校验</span>
              <strong className="stat-value">
                {verifiedCount}
                <small> / {task.fields.length}</small>
              </strong>
              <span className="stat-hint">规则 + 模型复核</span>
            </div>
          </section>

          {canConfirm && (
            <section className={`confirm-bar ${changedKeys.size > 0 ? 'has-changes' : ''}`}>
              <div className="confirm-copy">
                <span className="confirm-icon">
                  <ShieldAlert size={18} />
                </span>
                <div>
                  <strong>抽取结果等待人工确认</strong>
                  <p>
                    标黄字段未通过证据校验或置信度不足。确认后立即写库，未修改字段一并视为人工确认。
                  </p>
                </div>
              </div>
              <div className="confirm-actions">
                {changedKeys.size > 0 && (
                  <span className="change-pill">
                    <PencilLine size={12} />
                    已修改 {changedKeys.size} 项
                  </span>
                )}
                <button className="btn btn-primary" disabled={busy} onClick={submitConfirm}>
                  <CheckCheck size={15} />
                  {busy ? '提交中…' : '确认并写库'}
                </button>
              </div>
            </section>
          )}

          <section className="surface fields-surface">
            <div className="surface-head">
              <div>
                <h2>
                  <Table2 size={15} />
                  字段评审
                </h2>
                <p>
                  {canConfirm
                    ? '可直接在内联编辑区修正字段值；改动会被标记并随确认一并提交。'
                    : terminal
                      ? '任务已结束，字段与证据引用保持只读。'
                      : '运行 Agent 后，抽取字段、置信度与证据引用会显示在这里。'}
                </p>
              </div>
              <span className="surface-badge mono">
                {filteredFields.length === task.fields.length
                  ? `${task.fields.length} FIELDS`
                  : `${filteredFields.length} / ${task.fields.length}`}
              </span>
            </div>

            <div className="fields-toolbar">
              <div className="search-field">
                <Search size={14} />
                <input
                  aria-label="筛选字段"
                  placeholder="筛选字段、值、证据或条款号…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query && (
                  <button className="icon-btn icon-btn-xs" aria-label="清空筛选" onClick={() => setQuery('')}>
                    <X size={12} />
                  </button>
                )}
              </div>
              <button
                className={`toggle-chip ${onlyReview ? 'active' : ''}`}
                onClick={() => setOnlyReview((value) => !value)}
              >
                <AlertTriangle size={13} />
                仅看待复核
                <span>{pending.length}</span>
              </button>
            </div>

            <div className="fields-table-wrap">
              <table className="fields-table">
                <colgroup>
                  <col className="col-field" />
                  <col className="col-value" />
                  <col className="col-conf" />
                  <col className="col-evidence" />
                </colgroup>
                <thead>
                  <tr>
                    <th>字段</th>
                    <th>抽取结果</th>
                    <th>置信度</th>
                    <th>证据与校验</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFields.map((field) => (
                    <FieldRow
                      key={field.field_key}
                      field={field}
                      value={draft[field.field_key] ?? ''}
                      editable={canConfirm && !busy}
                      dirty={changedKeys.has(field.field_key)}
                      onChange={(value) => setDraft((prev) => ({ ...prev, [field.field_key]: value }))}
                    />
                  ))}
                  {filteredFields.length === 0 && (
                    <tr>
                      <td colSpan={4}>
                        <div className="fields-empty">
                          <FileSearch size={22} />
                          <strong>
                            {task.fields.length === 0
                              ? terminal
                                ? '没有可显示的字段'
                                : '尚未抽取字段'
                              : '没有匹配当前筛选条件的字段'}
                          </strong>
                          <p>
                            {task.fields.length === 0
                              ? terminal
                                ? '该任务未产生字段结果，可查看右侧活动流排查原因。'
                                : '点击右上角「开始抽取」运行 Agent。'
                              : '调整关键词或关闭「仅看待复核」后再试。'}
                          </p>
                          {(query || onlyReview) && (
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => {
                                setQuery('')
                                setOnlyReview(false)
                              }}
                            >
                              清除筛选
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="detail-footnote mono">
            <Sparkles size={12} />
            EVIDENCE FIRST · HUMAN IN THE LOOP · 模型产出草稿，人签字后才写库
          </div>
        </div>

        <ActivityRail task={task} events={events} connection={connection} />
      </div>
    </div>
  )
}

function FieldRow({
  field,
  value,
  editable,
  dirty,
  onChange,
}: {
  field: TaskField
  value: string
  editable: boolean
  dirty: boolean
  onChange: (value: string) => void
}) {
  const flagged = isFlagged(field)
  const confidence = safeConfidence(field.confidence)
  const label = FIELD_LABELS[field.field_key] ?? field.field_key

  let verifyTone: 'ok' | 'warn' | 'danger' | 'neutral' = 'neutral'
  let verifyLabel = '未校验'
  if (flagged) {
    verifyTone = field.verified === false ? 'danger' : 'warn'
    verifyLabel = field.verified === false ? '证据未通过' : '需人工复核'
  } else if (field.verified === true) {
    verifyTone = 'ok'
    verifyLabel = '证据通过'
  } else if (field.verified === false) {
    verifyTone = 'danger'
    verifyLabel = '证据未通过'
  }

  const VerifyIcon =
    verifyTone === 'ok'
      ? ShieldCheck
      : verifyTone === 'warn'
        ? AlertTriangle
        : verifyTone === 'danger'
          ? ShieldX
          : CircleDashed

  return (
    <tr className={`${flagged ? 'row-flag' : ''} ${dirty ? 'row-dirty' : ''}`}>
      <td className="cell-field">
        <div className="field-name">{label}</div>
        <div className="field-key-row">
          <code className="field-key mono">{field.field_key}</code>
          {dirty && <span className="dirty-tag">已修改</span>}
        </div>
      </td>
      <td className="cell-value">
        {editable ? (
          <textarea
            aria-label={`编辑${label}`}
            value={value}
            rows={2}
            spellCheck={false}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <div className={`field-value-text ${normalize(field.value) ? '' : 'empty-value'}`}>
            {normalize(field.value) || '未提取到值'}
          </div>
        )}
      </td>
      <td className="cell-conf">
        <div className="conf-number mono">{confidence.toFixed(2)}</div>
        <span className="confidence-track" aria-hidden="true">
          <i
            className={confidence < 0.7 ? 'low' : ''}
            style={{ width: `${confidence * 100}%` }}
          />
        </span>
      </td>
      <td className="cell-evidence">
        <div className="evidence-head">
          {field.source_clause_id ? (
            <span className="clause-chip mono">
              <Quote size={11} />
              {field.source_clause_id}
            </span>
          ) : (
            <span className="clause-chip clause-chip-empty">无出处</span>
          )}
          <span className={`verify-badge verify-${verifyTone}`}>
            <VerifyIcon size={11} />
            {verifyLabel}
          </span>
        </div>
        {field.evidence && <blockquote className="evidence-quote">{field.evidence}</blockquote>}
        {field.verify_note && (
          <div className="verify-note">
            <Info size={12} />
            <span>{field.verify_note}</span>
          </div>
        )}
        {!field.evidence && <div className="evidence-missing">未提供原文证据引用</div>}
      </td>
    </tr>
  )
}
