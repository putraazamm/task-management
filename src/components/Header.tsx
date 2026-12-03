import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { shortDate, weekOf } from '../lib/format'
import { useMediaQuery } from '../lib/useMediaQuery'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export type SortMode = 'priority' | 'due'
const SORT_LABEL: Record<SortMode, string> = { priority: 'Priority', due: 'Due date' }

const Chevron = ({ dir }: { dir: 'left' | 'right' | 'down' }) => (
  <svg
    viewBox="0 0 16 16"
    className={clsx('size-3.5', dir === 'right' && 'rotate-180', dir === 'down' && '-rotate-90')}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d="M10 3.5 5.5 8l4.5 4.5" />
  </svg>
)

const pill =
  'rounded-full bg-control text-ink shadow-[0_0_0_0.5px_var(--line)] transition-[background-color,transform] duration-150 hover:bg-control-hover active:scale-[0.97]'

export function Header({
  userName,
  sortMode,
  onSort,
}: {
  userName: string
  sortMode: SortMode | null
  onSort: (mode: SortMode) => void
}) {
  const isPhone = useMediaQuery('(max-width: 767px)')
  const [weekOffset, setWeekOffset] = useState(0)
  const [direction, setDirection] = useState(0)
  const base = new Date()
  base.setDate(base.getDate() + weekOffset * 7)
  const { start, end } = weekOf(base)
  const label = isPhone
    ? `${start.getDate()} ${MONTHS[start.getMonth()]} – ${end.getDate()} ${MONTHS[end.getMonth()]}`
    : `${shortDate(start)} - ${shortDate(end)}`

  const shift = (d: number) => {
    setDirection(d)
    setWeekOffset((w) => w + d)
  }

  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-4 md:px-8 md:pt-6 lg:px-[6%]">
      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="flex items-center gap-3"
      >
        <div className="grid size-9 place-items-center rounded-full bg-control text-[13px] font-semibold text-ink-2 shadow-[0_0_0_0.5px_var(--line)]">
          {userName.slice(0, 1)}
        </div>
        <p className="text-[19px] font-medium tracking-[-0.01em] md:text-[20px]">
          Welcome back, {userName}!
        </p>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30, delay: 0.05 }}
        className="flex w-full items-center gap-2 md:w-auto md:gap-3"
      >
        <div className="flex flex-1 items-center gap-1.5 md:flex-none">
          <button
            type="button"
            aria-label="Previous week"
            onClick={() => shift(-1)}
            className={clsx(pill, 'grid size-8 shrink-0 place-items-center text-ink-2')}
          >
            <Chevron dir="left" />
          </button>
          <div
            className={clsx(
              pill,
              'relative h-8 flex-1 overflow-hidden px-4 text-[13px] tabular-nums md:w-[190px] md:flex-none',
            )}
          >
            <AnimatePresence initial={false} custom={direction} mode="popLayout">
              <motion.span
                key={label}
                custom={direction}
                variants={{
                  enter: (d: number) => ({ opacity: 0, x: d * 24 }),
                  center: { opacity: 1, x: 0 },
                  exit: (d: number) => ({ opacity: 0, x: d * -24 }),
                }}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                className="absolute inset-0 grid place-items-center whitespace-nowrap"
              >
                {label}
              </motion.span>
            </AnimatePresence>
          </div>
          <button
            type="button"
            aria-label="Next week"
            onClick={() => shift(1)}
            className={clsx(pill, 'grid size-8 shrink-0 place-items-center text-ink-2')}
          >
            <Chevron dir="right" />
          </button>
        </div>

        <SortMenu sortMode={sortMode} onSort={onSort} />
      </motion.div>
    </header>
  )
}

function SortMenu({
  sortMode,
  onSort,
}: {
  sortMode: SortMode | null
  onSort: (mode: SortMode) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={clsx(pill, 'flex h-8 items-center gap-1.5 px-3.5 text-[13px] whitespace-nowrap')}
      >
        Sort by: {SORT_LABEL[sortMode ?? 'priority']}
        <Chevron dir="down" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, scale: 0.94, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -2, transition: { duration: 0.12 } }}
            transition={{ type: 'spring', stiffness: 500, damping: 32 }}
            style={{ transformOrigin: 'top right' }}
            className="absolute right-0 z-40 mt-2 w-44 rounded-2xl bg-[var(--sheet)] p-1 shadow-[var(--shadow-lift)] backdrop-blur-xl"
          >
            {(Object.keys(SORT_LABEL) as SortMode[]).map((m) => (
              <button
                key={m}
                role="menuitem"
                type="button"
                onClick={() => {
                  onSort(m)
                  setOpen(false)
                }}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-[13px] text-ink hover:bg-control-hover"
              >
                {SORT_LABEL[m]}
                {sortMode === m && <span className="text-accent">✓</span>}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
