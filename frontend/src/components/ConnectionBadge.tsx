import { CheckCircle2, LoaderCircle, Radio, WifiOff } from 'lucide-react'

export type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'offline' | 'ended'

const LABELS: Record<StreamStatus, string> = {
  connecting: '连接中',
  live: '实时连接',
  reconnecting: '重连中',
  offline: '已断开',
  ended: '流已结束',
}

export function ConnectionBadge({ status }: { status: StreamStatus }) {
  return (
    <span className={`connection-badge conn-${status}`} title={`SSE ${LABELS[status]}`}>
      {status === 'live' && <Radio size={12} />}
      {(status === 'connecting' || status === 'reconnecting') && (
        <LoaderCircle size={12} className="spin" />
      )}
      {status === 'offline' && <WifiOff size={12} />}
      {status === 'ended' && <CheckCircle2 size={12} />}
      <span>{LABELS[status]}</span>
    </span>
  )
}
