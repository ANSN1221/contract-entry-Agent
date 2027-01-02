import { useEffect, useState, type ComponentType } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  FileCode2,
  History,
  Play,
  RotateCw,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react'
import type { EventLine, TaskDetail, TaskStatus, Transition } from '../types'
import { STATUS_LABELS } from '../types'
import { copyText, formatDateTime, shortId } from '../utils'
import { ConnectionBadge, type StreamStatus } from './ConnectionBadge'

interface Props {
  task: TaskDetail
  events: EventLine[]
  connection: StreamStatus
}

interface EventMeta {
  label: string
  icon: ComponentType<{ size?: number | string; className?: string }>
  tone: 'neutral' | 'info' | 'ok' | 'warn' | 'danger'
}

const EVENT_META: Record<string, EventMeta> = {
  'task.queued': { label: '任务已入队', icon: Clock3, tone: 'neutral' },
  'task.running': { label: 'Agent 开始执行', icon: Play, tone: 'info' },
  'retrieval.done': { label: '条款召回完成', icon: Search, tone: 'info' },
  'extraction.done': { label: '字段抽取完成', icon: Sparkles, tone: 'info' },
  'verification.done': { label: '证据校验完成', icon: ShieldCheck, tone: 'info' },
  'extraction.retry': { label: '触发重新抽取', icon: RotateCw, tone: 'warn' },
  'task.await_confirm': { label: '等待人工确认', icon: AlertTriangle, tone: 'warn' },
  'task.confirmed': { label: '人工已确认', icon: UserCheck, tone: 'info' },
  'task.done': { label: '已写入数据库', icon: CheckCircle2, tone: 'ok' },
  'task.failed': { label: '执行失败', icon: XCircle, tone: 'danger' },
}

function fallbackMeta(type: string): EventMeta {
  return { label: type, icon: Clock3, tone: 'neutral' }
}

export function ActivityRail({ task, events, connection }: Props) {
  const [tab, setTab] = useState<'activity' | 'audit'>('activity')

  useEffect(() => {
    setTab('activity')
  }, [task.id])

  const transitions = [...task.transitions].sort((a, b) => b.id - a.id)

  return (
    <aside className="activity-rail" aria-label="任务检查器">
      <div className="rail-tabs" role="tablist">
        <button
          role="tab"
          aria-selected={tab === 'activity'}
          className={`rail-tab ${tab === 'activity' ? 'active' : ''}`}
          onClick={() => setTab('activity')}
        >
          <Sparkles size={13} />
          活动流
          <span>{events.length}</span>
        </button>
        <button
          role="tab"
          aria-selected={tab === 'audit'}
          className={`rail-tab ${tab === 'audit' ? 'active' : ''}`}
          onClick={() => setTab('audit')}
        >
          <History size={13} />
          审计链
          <span>{task.transitions.length}</span>
        </button>
      </div>

      <div className="rail-body">
        {tab === 'activity' ? (
          <div className="rail-section">
            <div className="rail-section-head">
              <span className="mono-label">SSE STREAM</span>
              <ConnectionBadge status={connection} />
            </div>
            {events.length === 0 ? (
              <div className="rail-empty">
                <span className="pulse-ring" />
                <strong>等待事件推送</strong>
                <p>任务执行后会在这里实时追加，断线会自动携带游标续传。</p>
              </div>
            ) : (
              <ol className="event-stream">
                {[...events].reverse().map((event) => {
                  const meta = EVENT_META[event.type] ?? fallbackMeta(event.type)
                  const Icon = meta.icon
                  const payloadKeys = Object.keys(event.payload ?? {})
                  return (
                    <li key={`${event.id}-${event.type}`} className={`event-item tone-${meta.tone}`}>
                      <span className="event-icon">
                        <Icon size={12} />
                      </span>
                      <div className="event-body">
                        <div className="event-title-row">
                          <strong>{meta.label}</strong>
                          <span className="event-time mono">
                            #{event.id} · {event.at}
                          </span>
                        </div>
                        {payloadKeys.length > 0 && (
                          <div className="payload-list">
                            {Object.entries(event.payload).map(([key, value]) => (
                              <div className="payload-row" key={key}>
                                <span className="payload-key">{key}</span>
                                <code className="payload-val">{formatPayloadValue(value)}</code>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
        ) : (
          <div className="rail-section">
            <div className="rail-section-head">
              <span className="mono-label">STATE MACHINE</span>
              <span className="rail-count">{task.transitions.length} 次迁移</span>
            </div>
            {transitions.length === 0 ? (
              <div className="rail-empty">
                <History size={18} />
                <strong>暂无状态迁移</strong>
                <p>任务状态每次变化都会生成一条审计记录。</p>
              </div>
            ) : (
              <ol className="audit-list">
                {transitions.map((item) => (
                  <AuditItem key={item.id} item={item} />
                ))}
              </ol>
            )}
          </div>
        )}

        <div className="inspector-card">
          <div className="rail-section-head">
            <span className="mono-label">INSPECTOR</span>
            <FileCode2 size={13} className="muted-icon" />
          </div>
          <dl className="inspector-list">
            <InspectorRow label="任务 ID" value={task.id} mono copyable />
            <InspectorRow label="文件路径" value={task.file_path} mono copyable wrap />
            <InspectorRow label="SHA-256" value={task.file_sha256} mono copyable truncate />
            <InspectorRow label="创建时间" value={formatDateTime(task.created_at)} />
            <InspectorRow label="更新时间" value={formatDateTime(task.updated_at)} />
          </dl>
        </div>
      </div>
    </aside>
  )
}

function AuditItem({ item }: { item: Transition }) {
  const fromLabel = STATUS_LABELS[item.from_status as TaskStatus] ?? item.from_status
  const toLabel = STATUS_LABELS[item.to_status as TaskStatus] ?? item.to_status
  return (
    <li className="audit-item">
      <span className={`status-dot dot-${item.to_status}`} />
      <div className="audit-body">
        <div className="audit-transition">
          <span className="audit-status">{fromLabel}</span>
          <span className="audit-arrow">→</span>
          <span className={`audit-status to-${item.to_status}`}>{toLabel}</span>
        </div>
        <div className="audit-meta mono">
          {formatDateTime(item.created_at)} · {item.actor}
          {item.request_id ? ` · ${shortId(item.request_id, 6)}` : ''}
        </div>
        {item.reason && <p className="audit-reason">{item.reason}</p>}
      </div>
    </li>
  )
}

function InspectorRow({
  label,
  value,
  mono,
  copyable,
  wrap,
  truncate,
}: {
  label: string
  value: string
  mono?: boolean
  copyable?: boolean
  wrap?: boolean
  truncate?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const shown = truncate && value.length > 18 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value
  return (
    <div className="inspector-row">
      <dt>{label}</dt>
      <dd className={`${mono ? 'mono' : ''} ${wrap ? 'wrap' : ''} ${truncate ? 'truncate' : ''}`}>
        <span title={value}>{shown}</span>
        {copyable && (
          <button
            className="copy-btn"
            title={copied ? '已复制' : `复制${label}`}
            aria-label={`复制${label}`}
            onClick={async () => {
              if (await copyText(value)) {
                setCopied(true)
                window.setTimeout(() => setCopied(false), 1500)
              }
            }}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
        )}
      </dd>
    </div>
  )
}

function formatPayloadValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value.length
      ? value.map((item) => (typeof item === 'object' ? JSON.stringify(item) : String(item))).join(', ')
      : '[]'
  }
  if (value && typeof value === 'object') return JSON.stringify(value)
  if (value === null || value === undefined) return 'null'
  return String(value)
}
