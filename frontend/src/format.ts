export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
}

export function sessionElapsed(session: { elapsed: number; since?: string | null; status: string }, now = Date.now()) {
  if (session.status !== 'running' || !session.since) return session.elapsed
  return session.elapsed + Math.max(0, Math.floor((now - Date.parse(session.since)) / 1000))
}

export const shortDate = (value: string) => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' })
  .format(new Date(value.length === 10 ? value + 'T12:00:00' : value))

export const timestamp = (value: string) => new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short',
}).format(new Date(value))

export const tags = (value: FormDataEntryValue | null) => String(value || '').split(',').map((tag) => tag.trim()).filter(Boolean)
export const asText = (value: FormDataEntryValue | null) => String(value || '').trim()
export const asId = (value: FormDataEntryValue | null) => value ? Number(value) : null
const minuteFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
export function readableMinutes(minutes: number) {
  if (minutes < 60) return minuteFormat.format(minutes) + ' min'
  const rest = minutes % 60
  return Math.floor(minutes / 60) + ' h' + (rest ? ' ' + minuteFormat.format(rest) + ' min' : '')
}
