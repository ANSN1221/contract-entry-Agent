export function shortId(id: string, length = 8): string {
  return id.slice(0, length)
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

// 后端 SQLite 会丢掉 UTC 时区标记，返回无 Z 的 ISO 字符串；按 UTC 解析后再换本地时区
function parseBackendDate(value: string): Date {
  const trimmed = value.trim()
  let normalized = trimmed
  if (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed) &&
    !/(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)
  ) {
    normalized = `${trimmed}Z`
  }
  return new Date(normalized)
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = parseBackendDate(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`
}

export function formatCompactTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = parseBackendDate(value)
  if (Number.isNaN(date.getTime())) return value
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`
}

export function formatClock(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
