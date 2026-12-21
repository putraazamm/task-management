import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import type { ViewMode } from '../types'
import type { Range } from '../lib/range'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = { apple: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], windows: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] }

export type CalendarSkin = 'apple' | 'windows'

export const WIN_FONT = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif'

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** Six Monday-start weeks covering the month */
function monthWeeks(first: Date) {
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - ((first.getDay() + 6) % 7))
  return Array.from({ length: 6 }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d)),
  )
}

const Arrow = ({ dir }: { dir: 'left' | 'right' | 'up' | 'down' }) => (
  <svg
    viewBox="0 0 16 16"
    className={clsx('size-3.5', dir === 'right' && 'rotate-180', dir === 'up' && 'rotate-90', dir === 'down' && '-rotate-90')}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M10 3.5 5.5 8l4.5 4.5" />
  </svg>
)

/**
 * Pick a day (Day), a whole week row (Week) or a month (Month). Weeks start on Monday, like the board.
 * Two looks: `apple` (macOS / iOS calendar) and `windows` (Windows 11 calendar flyout), so the picker
 * feels at home on the device.
 */
export function Calendar({
  mode,
  range,
  onPick,
  skin = 'apple',
  span,
  min,
}: {
  mode: ViewMode
  /** The selected period (highlighted) */
  range: Range
  onPick: (d: Date) => void
  skin?: CalendarSkin
  /** A softer tint across several days, e.g. a task's start → end while picking the end */
  span?: { start: Date; end: Date }
  /** Days before this can't be picked */
  min?: Date
}) {
  const today = new Date()
  const win = skin === 'windows'
  // Open on the month most of the period sits in (a week spanning two months → its Thursday's month)
  const [page, setPage] = useState(() => {
    const mid = new Date((range.start.getTime() + range.end.getTime()) / 2)
    return new Date(mid.getFullYear(), mode === 'month' ? 0 : mid.getMonth(), 1)
  })
  const [dir, setDir] = useState(0)
  const [hoverWeek, setHoverWeek] = useState<number | null>(null)

  const step = (d: number) => {
    setDir(d)
    setPage((p) => (mode === 'month' ? new Date(p.getFullYear() + d, 0, 1) : new Date(p.getFullYear(), p.getMonth() + d, 1)))
  }
  const title = mode === 'month' ? `${page.getFullYear()}` : `${MONTHS[page.getMonth()]} ${page.getFullYear()}`
  const inRange = (d: Date) => d >= range.start && d < range.end
  const inSpan = (d: Date) => !!span && d >= dayStart(span.start) && d <= dayStart(span.end)
  const disabled = (d: Date) => !!min && d < dayStart(min)
  // Windows' calendar scrolls months vertically; Apple's slides sideways.
  const axis = win ? 'y' : 'x'

  const prevLabel = mode === 'month' ? 'Previous year' : 'Previous month'
  const nextLabel = mode === 'month' ? 'Next year' : 'Next month'

  return (
    <div className={clsx('select-none', win ? 'w-[300px]' : 'w-[284px]')} style={win ? { fontFamily: WIN_FONT } : undefined}>
      {win ? (
        <div className="mb-1 flex items-center justify-between pl-2">
          <p className="text-[14px] font-semibold text-ink" aria-live="polite">
            {title}
          </p>
          <div className="flex">
            <button type="button" aria-label={prevLabel} onClick={() => step(-1)} className="grid size-8 place-items-center rounded-[4px] text-ink-2 hover:bg-[var(--win-hover)] active:bg-[var(--win-press)]">
              <Arrow dir="up" />
            </button>
            <button type="button" aria-label={nextLabel} onClick={() => step(1)} className="grid size-8 place-items-center rounded-[4px] text-ink-2 hover:bg-[var(--win-hover)] active:bg-[var(--win-press)]">
              <Arrow dir="down" />
            </button>
          </div>
        </div>
      ) : (
        <div className="mb-2 flex items-center justify-between px-1">
          <button type="button" aria-label={prevLabel} onClick={() => step(-1)} className="grid size-8 place-items-center rounded-full text-accent hover:bg-control-hover">
            <Arrow dir="left" />
          </button>
          <p className="text-[15px] font-semibold" aria-live="polite">
            {title}
          </p>
          <button type="button" aria-label={nextLabel} onClick={() => step(1)} className="grid size-8 place-items-center rounded-full text-accent hover:bg-control-hover">
            <Arrow dir="right" />
          </button>
        </div>
      )}

      <div className="relative overflow-hidden">
        <AnimatePresence initial={false} custom={dir} mode="popLayout">
          <motion.div
            key={title}
            custom={dir}
            variants={{
              enter: (d: number) => ({ opacity: 0, [axis]: d * 30 }),
              center: { opacity: 1, x: 0, y: 0 },
              exit: (d: number) => ({ opacity: 0, [axis]: d * -30 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
          >
            {mode === 'month' ? (
              <div className={clsx('grid grid-cols-3', win ? 'gap-1' : 'gap-1.5')}>
                {MONTHS.map((m, i) => {
                  const d = new Date(page.getFullYear(), i, 1)
                  const selected = inRange(d)
                  const current = today.getFullYear() === d.getFullYear() && today.getMonth() === i
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onPick(d)}
                      className={clsx(
                        'text-[14px] transition-colors',
                        win
                          ? clsx(
                              'mx-auto grid size-16 place-items-center rounded-full',
                              current ? 'bg-[var(--win-accent)] font-semibold text-[var(--win-on-accent)]' : 'text-ink hover:bg-[var(--win-hover)]',
                              selected && !current && 'shadow-[inset_0_0_0_2px_var(--win-accent)]',
                            )
                          : clsx(
                              'h-11 rounded-xl',
                              selected ? 'bg-accent font-semibold text-white' : current ? 'font-semibold text-accent hover:bg-control-hover' : 'text-ink hover:bg-control-hover',
                            ),
                      )}
                    >
                      {m.slice(0, 3)}
                    </button>
                  )
                })}
              </div>
            ) : (
              <div role="grid" aria-label={title} onPointerLeave={() => setHoverWeek(null)}>
                <div className={clsx('grid grid-cols-7 pb-1 text-center font-medium', win ? 'text-[12px] text-ink' : 'text-[11px] text-ink-3')}>
                  {WEEKDAYS[skin].map((w, i) => (
                    <span key={i} className={win ? 'py-1' : undefined}>
                      {w}
                    </span>
                  ))}
                </div>
                {monthWeeks(page).map((week, wi) => {
                  const weekSelected = mode === 'week' && inRange(week[0])
                  const weekHover = mode === 'week' && hoverWeek === wi && !weekSelected
                  return (
                    <div
                      key={wi}
                      role="row"
                      onPointerEnter={() => setHoverWeek(wi)}
                      className={clsx(
                        'grid grid-cols-7 transition-colors',
                        win ? 'rounded-[4px]' : 'rounded-full',
                        weekSelected && (win ? 'bg-[var(--win-accent-soft)]' : 'bg-accent text-white'),
                        weekHover && (win ? 'bg-[var(--win-hover)]' : 'bg-control-hover'),
                      )}
                    >
                      {week.map((d) => {
                        const outside = d.getMonth() !== page.getMonth()
                        const isToday = sameDay(d, today)
                        const daySelected = mode === 'day' && inRange(d)
                        const tinted = mode === 'day' && !daySelected && inSpan(d)
                        const off = disabled(d)
                        const label = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
                        return (
                          <button
                            key={d.toISOString()}
                            type="button"
                            role="gridcell"
                            disabled={off}
                            aria-selected={daySelected || weekSelected}
                            aria-current={isToday ? 'date' : undefined}
                            aria-label={label}
                            onClick={() => onPick(d)}
                            className={clsx(
                              'mx-auto my-0.5 grid place-items-center rounded-full text-[14px] tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-30',
                              win ? 'size-10' : 'size-9',
                              win
                                ? clsx(
                                    // Windows: today is a filled accent circle, the selection an accent ring.
                                    isToday
                                      ? 'bg-[var(--win-accent)] font-semibold text-[var(--win-on-accent)]'
                                      : outside
                                        ? 'text-ink-3'
                                        : 'text-ink',
                                    daySelected && (isToday ? 'shadow-[0_0_0_2px_var(--win-accent),inset_0_0_0_2px_var(--win-surface)]' : 'shadow-[inset_0_0_0_2px_var(--win-accent)]'),
                                    tinted && !isToday && 'bg-[var(--win-accent-soft)]',
                                    mode === 'day' && !isToday && !off && 'hover:bg-[var(--win-hover)] active:bg-[var(--win-press)]',
                                  )
                                : daySelected
                                  ? 'bg-accent font-semibold text-white'
                                  : weekSelected
                                    ? clsx('text-white', isToday && 'font-bold underline underline-offset-4')
                                    : clsx(
                                        isToday ? 'font-semibold text-accent' : outside ? 'text-ink-3' : 'text-ink',
                                        tinted && 'bg-[color-mix(in_srgb,var(--accent)_14%,transparent)]',
                                        mode === 'day' && !off && 'hover:bg-control-hover',
                                      ),
                              !win && weekSelected && outside && 'opacity-70',
                            )}
                          >
                            {d.getDate()}
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

/** The popover around a calendar, styled for the device. */
export const calendarSurface = (skin: CalendarSkin) =>
  skin === 'windows'
    ? 'rounded-[8px] bg-[var(--win-surface)] p-2 shadow-[0_0_0_1px_var(--win-stroke),0_8px_16px_rgba(0,0,0,0.14)]'
    : 'rounded-2xl bg-[var(--sheet)] p-2 shadow-[var(--shadow-lift)] backdrop-blur-xl'
