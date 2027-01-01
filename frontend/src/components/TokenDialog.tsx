import { useEffect, useState, type FormEvent } from 'react'
import { Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react'
import { Modal } from './Modal'

interface Props {
  open: boolean
  current: string
  onClose: () => void
  onSave: (token: string) => void
}

export function TokenDialog({ open, current, onClose, onSave }: Props) {
  const [value, setValue] = useState(current)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (open) {
      setValue(current)
      setVisible(false)
    }
  }, [open, current])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSave(value.trim())
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      icon={<KeyRound size={18} />}
      title="访问凭证"
      subtitle="凭证只保存在当前浏览器的 localStorage，不会写入日志。"
      width={500}
    >
      <form className="form-stack" onSubmit={submit}>
        <label className="field-label">
          <span>Bearer Token</span>
          <div className="secret-input">
            <input
              autoFocus
              type={visible ? 'text' : 'password'}
              value={value}
              placeholder="粘贴短期签名 token 或长期 API_TOKEN"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setValue(event.target.value)}
            />
            <button
              type="button"
              className="icon-btn"
              aria-label={visible ? '隐藏凭证' : '显示凭证'}
              onClick={() => setVisible((v) => !v)}
            >
              {visible ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </label>

        <div className="token-note">
          <ShieldCheck size={14} />
          <div>
            <strong>开发 / 本地演示环境</strong>
            <p>
              服务端未配置任何鉴权时可留空直接使用。若服务端已配置 <code>API_TOKEN_SECRET</code> 或{' '}
              <code>API_TOKEN</code>，请粘贴对应 token。
            </p>
          </div>
        </div>

        <footer className="modal-actions">
          {current ? (
            <button
              type="button"
              className="btn btn-ghost btn-danger-text"
              onClick={() => {
                setValue('')
                onSave('')
              }}
            >
              清除凭证
            </button>
          ) : (
            <span className="modal-hint">当前未保存凭证</span>
          )}
          <div className="modal-actions-buttons">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              取消
            </button>
            <button type="submit" className="btn btn-primary">
              保存凭证
            </button>
          </div>
        </footer>
      </form>
    </Modal>
  )
}
