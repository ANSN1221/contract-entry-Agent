import { useEffect, useState, type FormEvent } from 'react'
import { FilePlus2, FlaskConical, Sparkles } from 'lucide-react'
import { Modal } from './Modal'

interface Payload {
  original_filename: string
  file_sha256: string
  file_path: string
}

interface Props {
  open: boolean
  disabled: boolean
  onClose: () => void
  onSubmit: (payload: Payload) => Promise<boolean | void> | boolean | void
}

// 默认值指向仓库里的合成样例，点一下就能跑通完整链路
export const SAMPLE_TASK: Payload = {
  original_filename: '合同样例-软件服务采购.pdf',
  file_sha256: 'c'.repeat(64),
  file_path: 'data/samples/合同样例-软件服务采购.pdf',
}

export function NewTaskForm({ open, disabled, onClose, onSubmit }: Props) {
  const [form, setForm] = useState<Payload>(SAMPLE_TASK)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setForm(SAMPLE_TASK)
    setError('')
  }, [open])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const payload: Payload = {
      original_filename: form.original_filename.trim(),
      file_path: form.file_path.trim(),
      file_sha256: form.file_sha256.trim().toLowerCase(),
    }
    if (!payload.original_filename) {
      setError('请填写合同文件名')
      return
    }
    if (!payload.file_path) {
      setError('请填写合同文件的相对路径')
      return
    }
    if (!/^[0-9a-f]{64}$/.test(payload.file_sha256)) {
      setError('SHA-256 需为 64 位十六进制字符串')
      return
    }
    setError('')
    const ok = await onSubmit(payload)
    if (ok !== false) onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      dismissible={!disabled}
      icon={<FilePlus2 size={18} />}
      title="新建合同任务"
      subtitle="登记待处理的合同 PDF，随后交给 Agent 抽取、校验并等待人工确认。"
      width={580}
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        <div className="sample-row">
          <div className="sample-copy">
            <span className="sample-badge"><FlaskConical size={12} /> 合成样例</span>
            <span>无需准备文件，使用仓库内置的软件服务采购合同跑通完整链路。</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setForm(SAMPLE_TASK)
              setError('')
            }}
          >
            填入样例
          </button>
        </div>

        <label className="field-label">
          <span>文件名 <em>*</em></span>
          <input
            autoFocus
            value={form.original_filename}
            maxLength={255}
            placeholder="例如：软件服务采购合同.pdf"
            onChange={(event) => setForm({ ...form, original_filename: event.target.value })}
          />
        </label>

        <label className="field-label">
          <span>文件路径 <em>*</em></span>
          <input
            value={form.file_path}
            maxLength={512}
            placeholder="data/samples/合同样例.pdf"
            spellCheck={false}
            onChange={(event) => setForm({ ...form, file_path: event.target.value })}
          />
          <small>相对服务端工作目录的路径，只用于登记与追溯，不会上传文件内容。</small>
        </label>

        <label className="field-label">
          <span>SHA-256 <em>*</em></span>
          <input
            className="mono-input"
            value={form.file_sha256}
            maxLength={64}
            placeholder="64 位十六进制摘要"
            spellCheck={false}
            onChange={(event) => setForm({ ...form, file_sha256: event.target.value })}
          />
          <small>用于幂等校验与文件身份确认。</small>
        </label>

        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}

        <footer className="modal-actions">
          <span className="modal-hint"><Sparkles size={12} /> 创建后可立即开始抽取</span>
          <div className="modal-actions-buttons">
            <button type="button" className="btn btn-ghost" disabled={disabled} onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={disabled}>
              {disabled ? '创建中…' : '创建任务'}
            </button>
          </div>
        </footer>
      </form>
    </Modal>
  )
}
