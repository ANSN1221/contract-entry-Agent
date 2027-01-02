import copy from 'copy-to-clipboard'
import dayjs from 'dayjs'
import utc from 'dayjs/plugin/utc'

dayjs.extend(utc)

export function shortId(id: string, length = 8): string {
  return id.slice(0, length)
}

const NAIVE_BACKEND_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const HAS_ZONE = /(Z|[+-]\d{2}:?\d{2})$/i

// 后端 SQLite 会丢掉 UTC 时区标记，返回无 Z 的 ISO 字符串；按 UTC 解析后再换本地时区
function parseBackendDate(value: string) {
  const trimmed = value.trim()
  if (NAIVE_BACKEND_ISO.test(trimmed) && !HAS_ZONE.test(trimmed)) {
    return dayjs.utc(trimmed).local()
  }
  return dayjs(trimmed)
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = parseBackendDate(value)
  return date.isValid() ? date.format('YYYY-MM-DD HH:mm') : value
}

export function formatCompactTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = parseBackendDate(value)
  return date.isValid() ? date.format('MM-DD HH:mm') : value
}

export function formatClock(value: string | null | undefined): string {
  if (!value) return '—'
  const date = dayjs(value)
  return date.isValid() ? date.format('HH:mm:ss') : value
}

export async function copyText(text: string): Promise<boolean> {
  try {
    return copy(text)
  } catch {
    return false
  }
}
