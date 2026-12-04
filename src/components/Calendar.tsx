import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import type { ViewMode } from '../types'
import type { Range } from '../lib/range'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

/** Six Monday-start weeks covering the month */
function monthWeeks(first: Date) {
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - ((first.getDay() + 6) % 7))
  return Array.from({ length: 6 }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d)),
  )
}

const Arrow = ({ dir }: { dir: 'left' | 'right' }) => (
  <svg viewBox="0 0 16 16" className={clsx('size-3.5', dir === 'right' && 'rotate-180')} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M10 3.5 5.5 8l4.5 4.5" />
  </svg>
)

/**
 * Pick the period to show: a day (Day), a whole week row (Week) or a month (Month).
 * Weeks start on Monday, like the board.
 */
export function Calendar({ mode, range, onPick }: { mode: ViewMode; range: Range; onPick: (d: Date) => void }) {
  const today = new Date()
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

  return (
    <div className="w-[284px] select-none">
      <div className="mb-2 flex items-center justify-between px-1">
        <button type="button" aria-label={mode === 'month' ? 'Previous year' : 'Previous month'} onClick={() => step(-1)} className="grid size-8 place-items-center rounded-full text-accent hover:bg-control-hover">
          <Arrow dir="left" />
        </button>
        <p className="text-[15px] font-semibold" aria-live="polite">
          {title}
        </p>
        <button type="button" aria-label={mode === 'month' ? 'Next year' : 'Next month'} onClick={() => step(1)} className="grid size-8 place-items-center rounded-full text-accent hover:bg-control-hover">
          <Arrow dir="right" />
        </button>
      </div>

      <div className="relative overflow-hidden">
        <AnimatePresence initial={false} custom={dir} mode="popLayout">
          <motion.div
            key={title}
            custom={dir}
            variants={{
              enter: (d: number) => ({ opacity: 0, x: d * 30 }),
              center: { opacity: 1, x: 0 },
              exit: (d: number) => ({ opacity: 0, x: d * -30 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
          >
            {mode === 'month' ? (
              <div className="grid grid-cols-3 gap-1.5">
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
                        'h-11 rounded-xl text-[14px] transition-colors',
                        selected ? 'bg-accent font-semibold text-white' : current ? 'font-semibold text-accent hover:bg-control-hover' : 'text-ink hover:bg-control-hover',
                      )}
                    >
                      {m.slice(0, 3)}
                    </button>
                  )
                })}
              </div>
            ) : (
              <div role="grid" aria-label={title} onPointerLeave={() => setHoverWeek(null)}>
                <div className="grid grid-cols-7 pb-1 text-center text-[11px] font-medium text-ink-3">
                  {WEEKDAYS.map((w, i) => (
                    <span key={i}>{w}</span>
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
                        'grid grid-cols-7 rounded-full transition-colors',
                        weekSelected && 'bg-accent text-white',
                        weekHover && 'bg-control-hover',
                      )}
                    >
                      {week.map((d) => {
                        const outside = d.getMonth() !== page.getMonth()
                        const isToday = sameDay(d, today)
                        const daySelected = mode === 'day' && inRange(d)
                        return (
                          <button
                            key={d.toISOString()}
                            type="button"
                            role="gridcell"
                            aria-selected={daySelected || weekSelected}
                            aria-label={d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                            onClick={() => onPick(d)}
                            className={clsx(
                              'mx-auto my-0.5 grid size-9 place-items-center rounded-full text-[14px] tabular-nums transition-colors',
                              daySelected
                                ? 'bg-accent font-semibold text-white'
                                : weekSelected
                                  ? clsx('text-white', isToday && 'font-bold underline underline-offset-4')
                                  : clsx(
                                      isToday ? 'font-semibold text-accent' : outside ? 'text-ink-3' : 'text-ink',
                                      mode === 'day' && 'hover:bg-control-hover',
                                    ),
                              weekSelected && outside && 'opacity-70',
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
