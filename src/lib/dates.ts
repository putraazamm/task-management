/** Calendar days as "YYYY-MM-DD" in local time (no time zone surprises). */

const pad = (n: number) => String(n).padStart(2, '0')

export const toYmd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export function fromYmd(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

export const addDaysYmd = (s: string, n: number) => toYmd(addDays(fromYmd(s), n))

/** Whole days from a to b (DST-safe). */
export const daysBetween = (a: Date, b: Date) =>
  Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000)

/** Inclusive length of a schedule, in days. */
export const spanDays = (startOn: string, endOn: string) => daysBetween(fromYmd(startOn), fromYmd(endOn)) + 1

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "Mon, 22 Dec" (adds the year when it isn't this year) */
export function formatDay(d: Date, opts: { weekday?: boolean } = {}) {
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return d.toLocaleDateString('en-GB', {
    weekday: opts.weekday === false ? undefined : 'short',
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  })
}

/** "22 – 26 Dec", "29 Dec – 2 Jan", "22 Dec" */
export function formatSpan(startOn: string, endOn: string) {
  const a = fromYmd(startOn)
  const b = fromYmd(endOn)
  if (startOn === endOn) return formatDay(a, { weekday: false })
  const sameMonth = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()
  return sameMonth ? `${a.getDate()} – ${formatDay(b, { weekday: false })}` : `${formatDay(a, { weekday: false })} – ${formatDay(b, { weekday: false })}`
}

// ---------- Which date picker feels at home on this device ----------

/**
 * - `native`: phones and tablets (iPhone, iPad, Android) get the system picker — iOS wheels or
 *   calendar, Android's Material calendar — by using the browser's own date input.
 * - `apple`: a Mac gets an Apple-style calendar popover.
 * - `windows`: Windows gets a Windows 11 (Fluent) style calendar popover.
 */
export type PickerStyle = 'native' | 'apple' | 'windows'

export function pickerStyle(): PickerStyle {
  if (typeof navigator === 'undefined') return 'apple'
  const ua = navigator.userAgent
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? ''
  const iPadAsMac = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1
  if (/iPhone|iPad|iPod|Android/i.test(ua) || iPadAsMac) return 'native'
  if (/Win/i.test(platform) || /Windows/i.test(ua)) return 'windows'
  if (/Mac/i.test(platform) || /Macintosh/.test(ua)) return 'apple'
  // Linux, ChromeOS and the rest: the browser's own picker matches the system best.
  return 'native'
}

export const PICKER: PickerStyle = pickerStyle()
