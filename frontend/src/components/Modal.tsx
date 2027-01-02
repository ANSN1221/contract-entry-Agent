import type { ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

interface Props {
  open: boolean
  onClose: () => void
  title?: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  children: ReactNode
  width?: number
  className?: string
  /** 提交中或不可中断时禁止 Esc/点击遮罩/右上角关闭 */
  dismissible?: boolean
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  children,
  width = 560,
  className,
  dismissible = true,
}: Props) {
  function handleOpenChange(next: boolean) {
    if (!next && dismissible) onClose()
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop" />
        <Dialog.Content
          className={`modal-panel ${className ?? ''}`}
          style={{ width: `min(${width}px, calc(100vw - 32px))` }}
          onEscapeKeyDown={(event) => {
            if (!dismissible) event.preventDefault()
          }}
          onPointerDownOutside={(event) => {
            if (!dismissible) event.preventDefault()
          }}
          onInteractOutside={(event) => {
            if (!dismissible) event.preventDefault()
          }}
        >
          {(title || subtitle) && (
            <header className="modal-head">
              <div className="modal-head-main">
                {icon && <span className="modal-icon">{icon}</span>}
                <div>
                  {title && <Dialog.Title asChild><h2>{title}</h2></Dialog.Title>}
                  {subtitle && (
                    <Dialog.Description asChild>
                      <p>{subtitle}</p>
                    </Dialog.Description>
                  )}
                </div>
              </div>
              <Dialog.Close asChild disabled={!dismissible}>
                <button className="icon-btn" aria-label="关闭对话框" disabled={!dismissible}>
                  <X size={16} />
                </button>
              </Dialog.Close>
            </header>
          )}
          <div className="modal-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
