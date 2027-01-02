import {
  ArrowRight,
  CircleAlert,
  FileCheck2,
  FilePlus2,
  FlaskConical,
  LoaderCircle,
  Plus,
  Sparkles,
} from 'lucide-react'

interface Props {
  hasTasks: boolean
  busy: boolean
  onNewTask: () => void
  onCreateSample: () => void
  onShowPending: () => void
  onResetFilter: () => void
}

export function Welcome({
  hasTasks,
  busy,
  onNewTask,
  onCreateSample,
  onShowPending,
  onResetFilter,
}: Props) {
  if (hasTasks) {
    return (
      <div className="welcome welcome-compact">
        <div className="welcome-mark welcome-mark-sm">
          <FileCheck2 size={22} />
        </div>
        <h1>当前筛选下没有任务</h1>
        <p>切换状态筛选，或创建一个新的合同任务开始抽取。</p>
        <div className="welcome-actions">
          <button className="btn btn-primary" onClick={onNewTask}>
            <Plus size={15} />
            新建合同任务
          </button>
          <button className="btn btn-secondary" onClick={onResetFilter}>
            查看全部任务
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="welcome">
      <div className="welcome-backdrop" aria-hidden="true" />
      <div className="welcome-inner">
        <div className="welcome-mark">
          <FileCheck2 size={26} />
          <span className="welcome-mark-ring" />
        </div>
        <span className="eyebrow-chip welcome-eyebrow">
          <Sparkles size={11} />
          CONTRACT ENTRY AGENT
        </span>
        <h1>准备抽取哪份合同？</h1>
        <p className="welcome-lead">
          把合同交给 Agent：双路召回、字段抽取、证据校验，再交由你确认后写库。每一步都留在可回放的活动流里。
        </p>

        <div className="welcome-actions">
          <button className="btn btn-primary btn-lg" onClick={onNewTask}>
            <Plus size={16} />
            新建合同任务
          </button>
          <button className="btn btn-secondary btn-lg" disabled={busy} onClick={onCreateSample}>
            {busy ? <LoaderCircle size={15} className="spin" /> : <FlaskConical size={15} />}
            {busy ? '正在创建…' : '一键创建示例任务'}
          </button>
        </div>

        <div className="welcome-cards">
          <button className="welcome-card" disabled={busy} onClick={onCreateSample}>
            <span className="welcome-card-icon">
              <FlaskConical size={16} />
            </span>
            <span className="welcome-card-copy">
              <strong>合成样例合同</strong>
              <small>用内置软件服务采购合同跑通完整链路</small>
            </span>
            <ArrowRight size={14} className="welcome-card-arrow" />
          </button>
          <button className="welcome-card" onClick={onNewTask}>
            <span className="welcome-card-icon">
              <FilePlus2 size={16} />
            </span>
            <span className="welcome-card-copy">
              <strong>登记真实合同</strong>
              <small>填写文件名、路径与 SHA-256 创建任务</small>
            </span>
            <ArrowRight size={14} className="welcome-card-arrow" />
          </button>
          <button className="welcome-card" onClick={onShowPending}>
            <span className="welcome-card-icon">
              <CircleAlert size={16} />
            </span>
            <span className="welcome-card-copy">
              <strong>检查待确认队列</strong>
              <small>快速进入等待人工复核的任务</small>
            </span>
            <ArrowRight size={14} className="welcome-card-arrow" />
          </button>
        </div>

        <div className="welcome-foot mono">
          <span>SSE LIVE STREAM</span>
          <i />
          <span>EVIDENCE FIRST</span>
          <i />
          <span>HUMAN IN THE LOOP</span>
        </div>
      </div>
    </div>
  )
}
