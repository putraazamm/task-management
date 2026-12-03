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

/** Monday-start week containing `date` */
export function weekOf(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const offset = (start.getDay() + 6) % 7
  start.setDate(start.getDate() - offset)
  const end = new Date(start)
  end.setDate(start.getDate() + 6)
  return { start, end }
}

export const shortDate = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
