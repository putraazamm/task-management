const pad = (n: number) => String(n).padStart(2, '0')

/** "11:59AM | 4 December 2026" — matches the mockup */
export function formatDue(iso: string) {
  const d = new Date(iso)
  let h = d.getHours()
  const ampm = h >= 12 ? 'PM' : 'AM'
  h = h % 12 || 12
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  return `${h}:${pad(d.getMinutes())}${ampm} | ${date}`
}

export const isOverdue = (iso: string) => new Date(iso).getTime() < Date.now()

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
