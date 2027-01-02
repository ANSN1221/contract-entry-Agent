import { useEffect, useMemo, useState, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Command } from 'cmdk'
import { CornerDownLeft, Search } from 'lucide-react'

export interface CommandItem {
  id: string
  group: string
  label: string
  hint?: string
  keywords?: string
  icon: ReactNode
  run: () => void
}

interface Props {
  open: boolean
  onClose: () => void
  commands: CommandItem[]
}

interface CommandGroup {
  name: string
  items: CommandItem[]
}

export function CommandPalette({ open, onClose, commands }: Props) {
  const [query, setQuery] = useState('')

  useEffect(() => {
    if (open) setQuery('')
  }, [open])

  // 保持传入顺序分组：操作 → 筛选 → 任务
  const groups = useMemo<CommandGroup[]>(() => {
    const map = new Map<string, CommandItem[]>()
    for (const item of commands) {
      const list = map.get(item.group)
      if (list) list.push(item)
      else map.set(item.group, [item])
    }
    return [...map.entries()].map(([name, items]) => ({ name, items }))
  }, [commands])

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop palette-backdrop" />
        <Dialog.Content className="command-palette" aria-label="命令面板">
          <Dialog.Title className="sr-only">命令面板</Dialog.Title>
          <Dialog.Description className="sr-only">
            搜索并执行工作区命令，或跳转到指定任务。
          </Dialog.Description>
          <Command label="命令面板" loop>
            <div className="palette-input-row">
              <Search size={16} />
              <Command.Input
                autoFocus
                aria-label="搜索命令或任务"
                placeholder="搜索任务、执行命令…"
                value={query}
                onValueChange={setQuery}
              />
              <kbd>ESC</kbd>
            </div>
            <Command.List className="palette-list">
              <Command.Empty className="palette-empty">
                {query.trim() ? `没有匹配「${query.trim()}」的任务或命令` : '没有可执行的命令'}
              </Command.Empty>
              {groups.map((group) => (
                <Command.Group key={group.name} heading={group.name} className="palette-group">
                  {group.items.map((item) => (
                    <Command.Item
                      key={item.id}
                      value={`${item.label} ${item.hint ?? ''} ${item.keywords ?? ''} ${item.group}`}
                      className="palette-item"
                      onSelect={() => {
                        onClose()
                        item.run()
                      }}
                    >
                      <span className="palette-item-icon">{item.icon}</span>
                      <span className="palette-item-label">
                        <span>{item.label}</span>
                        {item.hint && <span className="palette-item-hint">{item.hint}</span>}
                      </span>
                      <CornerDownLeft size={13} className="palette-enter" />
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
            <div className="palette-foot">
              <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
              <span><kbd>↵</kbd> 执行</span>
              <span><kbd>esc</kbd> 关闭</span>
            </div>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
