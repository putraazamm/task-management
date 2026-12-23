import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import type { Department, Member, ViewMode } from '../types'
import { Avatar } from './Avatar'
import { Calendar, calendarSurface } from './Calendar'
import { PICKER, fromYmd, toYmd } from '../lib/dates'
import type { Range } from '../lib/range'

export type SortMode = 'priority' | 'due'
export type Screen = 'board' | 'schedule' | 'notes'
const SORT_LABEL: Record<SortMode, string> = { priority: 'Priority', due: 'Due date' }
const MODES: { id: ViewMode; label: string }[] = [
  { id: 'day', label: 'Day' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
]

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

interface Props {
  me: Member
  companyName: string
  departments: Department[]
  department: string
  /** Admins switch departments; teammates stay on their own */
  onDepartment?: (id: string) => void
  onOpenSettings: () => void
  mode: ViewMode
  onMode: (m: ViewMode) => void
  label: string
  /** -1 / 1: direction of the last step, for the slide animation */
  direction: number
  onShift: (dir: number) => void
  /** Jump to the current day / week / month */
  onToday: (mode: ViewMode) => void
  /** Show the period containing this date (from the calendar) */
  onPick: (date: Date) => void
  range: Range
  isCurrent: boolean
  sortMode: SortMode | null
  onSort: (mode: SortMode) => void
  /** Whose board is shown, and the choices to switch between */
  views: ViewOption[]
  view: string
  onView: (id: string) => void
  /** Kanban board or schedule (Gantt) */
  screen: Screen
  onScreen: (s: Screen) => void
}

export interface ViewOption {
  id: string
  label: string
  /** Absent for the combined "Everyone" board */
  member?: Member
}

export function Header({
  me,
  companyName,
  departments,
  department,
  onDepartment,
  onOpenSettings,
  mode,
  onMode,
  label,
  direction,
  onShift,
  onToday,
  onPick,
  range,
  isCurrent,
  sortMode,
  onSort,
  views,
  view,
  onView,
  screen,
  onScreen,
}: Props) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 pt-[max(16px,env(safe-area-inset-top))] pb-4 md:px-8 md:pt-6 lg:px-[6%]">
      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="flex min-w-0 items-center gap-3"
      >
        <motion.button
          type="button"
          onClick={onOpenSettings}
          data-tour="settings"
          aria-label="Open settings"
          title="Settings"
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.92 }}
          transition={{ type: 'spring', stiffness: 500, damping: 25 }}
          className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]"
        >
          <Avatar member={me} size={44} />
        </motion.button>
        <div className="min-w-0">
          <p className="truncate text-[19px] leading-tight font-medium tracking-[-0.01em] md:text-[20px]">
            {me.name}’s board
          </p>
          {/* Phones: company and department on separate lines so neither is cut off */}
          <div className="mt-0.5 text-[11px] leading-snug font-medium tracking-[0.06em] text-ink-2 uppercase sm:flex sm:items-center">
            <span className="block truncate sm:inline">{companyName}</span>
            <span className="mx-1.5 hidden text-ink-3 sm:inline">·</span>
            <DepartmentPicker departments={departments} value={department} onChange={onDepartment} />
          </div>
        </div>
      </motion.div>

      {/* Board / Schedule / Notes: always in the same place (top right; own row on phones), so it never jumps */}
      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30, delay: 0.03 }}
        className="w-full md:w-auto"
      >
        <ScreenSwitch screen={screen} onScreen={onScreen} />
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30, delay: 0.05 }}
        className={clsx('flex w-full flex-wrap items-center gap-2 md:gap-3 xl:flex-nowrap', screen === 'notes' && 'hidden')}
      >
        {screen !== 'notes' && (
          <>
        <PersonSwitch views={views} view={view} onView={onView} />

        {/* Date stepper — full width row on phones */}
        <div className="flex w-full items-center gap-1.5 md:order-2 md:w-auto">
          <button type="button" aria-label={`Previous ${mode}`} onClick={() => onShift(-1)} className={clsx(pill, 'grid size-8 shrink-0 place-items-center text-ink-2')}>
            <Chevron dir="left" />
          </button>
          <DateButton mode={mode} label={label} direction={direction} range={range} onPick={onPick} />
          <button type="button" aria-label={`Next ${mode}`} onClick={() => onShift(1)} className={clsx(pill, 'grid size-8 shrink-0 place-items-center text-ink-2')}>
            <Chevron dir="right" />
          </button>
          <TodayMenu mode={mode} isCurrent={isCurrent} onToday={onToday} />
        </div>

        <ModeSwitch mode={mode} onMode={onMode} modes={screen === 'schedule' ? MODES.filter((m) => m.id !== 'day') : MODES} />
        {screen === 'board' && (
          <div className="md:order-3">
            <SortMenu sortMode={sortMode} onSort={onSort} />
          </div>
        )}
          </>
        )}
      </motion.div>
    </header>
  )
}

/** Close a popover on outside tap or Esc */
function useDismiss(open: boolean, setOpen: (o: boolean) => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open, setOpen, ref])
}

const popover = 'absolute top-full z-40 mt-2 rounded-2xl bg-[var(--sheet)] p-2 shadow-[var(--shadow-lift)] backdrop-blur-xl'
const pop = {
  initial: { opacity: 0, scale: 0.95, y: -4 },
  animate: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.97, y: -2, transition: { duration: 0.12 } },
  transition: { type: 'spring' as const, stiffness: 500, damping: 32 },
}

const CalendarIcon = () => (
  <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
    <rect x="2.25" y="3" width="11.5" height="10.75" rx="2.25" />
    <path d="M2.25 6.5h11.5M5.25 1.75v2.5M10.75 1.75v2.5" />
  </svg>
)

/** The period label; tap it to pick a day, week or month from a calendar. */
function DateButton({
  mode,
  label,
  direction,
  range,
  onPick,
}: {
  mode: ViewMode
  label: string
  direction: number
  range: Range
  onPick: (d: Date) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(open, setOpen, ref)

  return (
    <div ref={ref} data-tour="date" className="relative flex flex-1 md:flex-none">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}. Choose a ${mode} from the calendar`}
        onClick={() => setOpen((o) => !o)}
        className={clsx(pill, 'relative h-8 w-full overflow-hidden px-4 text-[13px] tabular-nums md:w-[210px]', open && 'bg-control-hover')}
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
            className="absolute inset-0 flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <span className="text-ink-2">
              <CalendarIcon />
            </span>
            {label}
          </motion.span>
        </AnimatePresence>
      </button>
      {PICKER === 'native' && (
        // Phones and tablets: the system date picker (iOS wheels / Android calendar).
        // Picking any day shows the day, week or month it falls in.
        <input
          type="date"
          aria-label={`${label}. Choose a date`}
          value={toYmd(range.start)}
          onChange={(e) => e.target.value && onPick(fromYmd(e.target.value))}
          className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
          style={{ fontSize: 16 }}
        />
      )}
      <AnimatePresence>
        {open && PICKER !== 'native' && (
          <motion.div
            role="dialog"
            aria-label={`Choose a ${mode}`}
            {...(PICKER === 'windows'
              ? {
                  initial: { opacity: 0, y: -8 },
                  animate: { opacity: 1, y: 0 },
                  exit: { opacity: 0, transition: { duration: 0.1 } },
                  transition: { duration: 0.2, ease: [0, 0, 0, 1] as const },
                }
              : pop)}
            style={{ transformOrigin: 'top center' }}
            className={clsx('absolute top-full left-1/2 z-40 mt-2 -translate-x-1/2', calendarSurface(PICKER))}
          >
            <Calendar
              mode={mode}
              skin={PICKER}
              range={range}
              onPick={(d) => {
                onPick(d)
                setOpen(false)
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const TODAY_CHOICES: { mode: ViewMode; label: string; hint: string }[] = [
  { mode: 'day', label: 'Today', hint: 'Just today’s tasks' },
  { mode: 'week', label: 'This week', hint: 'Monday to Sunday' },
  { mode: 'month', label: 'This month', hint: 'The whole month' },
]

/** "Today" — jump back to now, as today only, this week or this month. */
function TodayMenu({ mode, isCurrent, onToday }: { mode: ViewMode; isCurrent: boolean; onToday: (m: ViewMode) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(open, setOpen, ref)

  return (
    <div ref={ref} data-tour="today" className="relative flex shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={clsx(pill, 'relative h-8 px-3.5 text-[13px] font-medium', isCurrent ? 'text-ink' : 'text-accent', open && 'bg-control-hover')}
      >
        Today
        {/* Dot: you're looking at another period */}
        <AnimatePresence>
          {!isCurrent && (
            <motion.span
              initial={{ opacity: 0, scale: 0 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0 }}
              className="absolute top-1 right-1.5 size-1.5 rounded-full bg-accent"
            />
          )}
        </AnimatePresence>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" {...pop} style={{ transformOrigin: 'top right' }} className={clsx(popover, 'right-0 w-52 p-1')}>
            {TODAY_CHOICES.map((c) => (
              <button
                key={c.mode}
                type="button"
                role="menuitem"
                onClick={() => {
                  onToday(c.mode)
                  setOpen(false)
                }}
                className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left hover:bg-control-hover"
              >
                <span>
                  <span className="block text-[14px] text-ink">{c.label}</span>
                  <span className="block text-[12px] text-ink-3">{c.hint}</span>
                </span>
                {isCurrent && mode === c.mode && <span className="text-accent">✓</span>}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** iOS-style segmented control */
function ModeSwitch({ mode, onMode, modes }: { mode: ViewMode; onMode: (m: ViewMode) => void; modes: typeof MODES }) {
  return (
    <div role="radiogroup" aria-label="Time frame" data-tour="timeframe" className="flex h-8 flex-1 rounded-full bg-control p-0.5 shadow-[0_0_0_0.5px_var(--line)] md:order-1 md:flex-none">
      {modes.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={mode === m.id}
          onClick={() => onMode(m.id)}
          className={clsx(
            'relative flex-1 rounded-full px-3 text-[13px] transition-colors duration-200 md:flex-none',
            mode === m.id ? 'text-ink' : 'text-ink-2 hover:text-ink',
          )}
        >
          {mode === m.id && (
            <motion.span
              layoutId="range-mode-pill"
              className="absolute inset-0 rounded-full bg-[var(--card)] shadow-[0_1px_3px_rgba(0,0,0,0.12),0_0_0_0.5px_var(--line)]"
              transition={{ type: 'spring', stiffness: 500, damping: 38 }}
            />
          )}
          <span className="relative z-10">{m.label}</span>
        </button>
      ))}
    </div>
  )
}

function SortMenu({ sortMode, onSort }: { sortMode: SortMode | null; onSort: (mode: SortMode) => void }) {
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
    <div ref={ref} data-tour="sort" className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={clsx(pill, 'flex h-8 items-center gap-1.5 px-3.5 text-[13px] whitespace-nowrap')}
      >
        <span className="hidden sm:inline">Sort by:</span> {SORT_LABEL[sortMode ?? 'priority']}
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

const GroupIcon = () => (
  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-[var(--card)] text-ink-2 shadow-[0_0_0_0.5px_var(--line)]" aria-hidden>
    <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="6" cy="6" r="2.2" />
      <circle cx="11" cy="6.8" r="1.8" />
      <path d="M2.5 13c.4-2.2 1.8-3.3 3.5-3.3s3.1 1.1 3.5 3.3M9.6 10.3c.4-.3.9-.5 1.4-.5 1.4 0 2.4.9 2.7 2.7" />
    </svg>
  </span>
)

const ViewIcon = ({ option }: { option: ViewOption }) =>
  option.member ? <Avatar member={option.member} size={20} /> : <GroupIcon />

/** Switch between Everyone / My tasks / each teammate: arrows step, the name opens a list. */
function PersonSwitch({ views, view, onView }: { views: ViewOption[]; view: string; onView: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [direction, setDirection] = useState(0)
  const ref = useRef<HTMLDivElement>(null)
  const index = Math.max(0, views.findIndex((v) => v.id === view))
  const current = views[index]

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const step = (dir: number) => {
    setDirection(dir)
    onView(views[(index + dir + views.length) % views.length].id)
  }
  const choose = (id: string) => {
    const to = views.findIndex((v) => v.id === id)
    setDirection(to > index ? 1 : -1)
    onView(id)
    setOpen(false)
  }

  if (!current) return null

  return (
    <div ref={ref} data-tour="people" className="relative flex w-full items-center gap-1.5 md:order-0 md:w-auto">
      <button type="button" aria-label="Previous board" onClick={() => step(-1)} className={clsx(pill, 'grid size-8 shrink-0 place-items-center text-ink-2')}>
        <Chevron dir="left" />
      </button>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Showing ${current.label}. Choose whose board to view`}
        onClick={() => setOpen((o) => !o)}
        className={clsx(pill, 'relative h-8 flex-1 overflow-hidden px-3 text-[13px] md:w-[168px] md:flex-none')}
      >
        <AnimatePresence initial={false} custom={direction} mode="popLayout">
          <motion.span
            key={current.id}
            custom={direction}
            variants={{
              enter: (d: number) => ({ opacity: 0, x: d * 20 }),
              center: { opacity: 1, x: 0 },
              exit: (d: number) => ({ opacity: 0, x: d * -20 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
            className="absolute inset-0 flex items-center justify-center gap-2 px-3"
          >
            <ViewIcon option={current} />
            <span className="truncate">{current.label}</span>
            <Chevron dir="down" />
          </motion.span>
        </AnimatePresence>
      </button>
      <button type="button" aria-label="Next board" onClick={() => step(1)} className={clsx(pill, 'grid size-8 shrink-0 place-items-center text-ink-2')}>
        <Chevron dir="right" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            aria-label="Whose board"
            initial={{ opacity: 0, scale: 0.95, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -2, transition: { duration: 0.12 } }}
            transition={{ type: 'spring', stiffness: 500, damping: 32 }}
            style={{ transformOrigin: 'top center' }}
            className="scroll-thin absolute top-full left-1/2 z-40 mt-2 max-h-[60vh] w-60 -translate-x-1/2 overflow-y-auto rounded-2xl bg-[var(--sheet)] p-1 shadow-[var(--shadow-lift)] backdrop-blur-xl"
          >
            {views.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={v.id === view}
                  onClick={() => choose(v.id)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[14px] text-ink hover:bg-control-hover"
                >
                  <ViewIcon option={v} />
                  <span className="min-w-0 flex-1 truncate">{v.label}</span>
                  {v.id === view && <span className="text-accent">✓</span>}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Department name under the welcome text; a dropdown for admins with several departments. */
function DepartmentPicker({
  departments,
  value,
  onChange,
}: {
  departments: Department[]
  value: string
  onChange?: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const name = departments.find((d) => d.id === value)?.name ?? ''

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  if (!onChange || departments.length < 2) return <span className="block truncate sm:inline">{name}</span>

  return (
    <div ref={ref} className="relative inline-block">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Department: ${name}. Change department`}
        data-tour="department"
        onClick={() => setOpen((o) => !o)}
        className="-mx-1.5 flex items-center gap-1 rounded-md px-1.5 py-0.5 tracking-[0.06em] uppercase transition-colors hover:bg-control-hover hover:text-ink"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={value}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
            className="truncate"
          >
            {name}
          </motion.span>
        </AnimatePresence>
        <Chevron dir="down" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            aria-label="Departments"
            initial={{ opacity: 0, scale: 0.95, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -2, transition: { duration: 0.12 } }}
            transition={{ type: 'spring', stiffness: 500, damping: 32 }}
            style={{ transformOrigin: 'top left' }}
            className="scroll-thin absolute top-full left-0 z-40 mt-1.5 max-h-[60vh] w-64 overflow-y-auto rounded-2xl bg-[var(--sheet)] p-1 text-[14px] font-normal tracking-normal normal-case shadow-[var(--shadow-lift)] backdrop-blur-xl"
          >
            {departments.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={d.id === value}
                  onClick={() => {
                    onChange(d.id)
                    setOpen(false)
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-ink hover:bg-control-hover"
                >
                  <span className="truncate">{d.name}</span>
                  {d.id === value && <span className="text-accent">✓</span>}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}

const BoardIcon = () => (
  <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
    <rect x="2" y="2.5" width="3.2" height="11" rx="1" />
    <rect x="6.4" y="2.5" width="3.2" height="7.5" rx="1" />
    <rect x="10.8" y="2.5" width="3.2" height="9.5" rx="1" />
  </svg>
)
const ScheduleIcon = () => (
  <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden>
    <path d="M2.5 4h6M5 8h8M3.5 12h5" strokeWidth="2.2" />
  </svg>
)

const NotesIcon = () => (
  <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 2.5h7.5L13 5v8.5H3zM5.5 6.5h5M5.5 9h3.5" />
  </svg>
)

/** Board ⇄ Schedule ⇄ Notes, an iOS-style segmented control with a sliding pill. */
function ScreenSwitch({ screen, onScreen }: { screen: Screen; onScreen: (s: Screen) => void }) {
  const options = [
    { id: 'board' as const, label: 'Board', icon: <BoardIcon />, key: 'B' },
    { id: 'schedule' as const, label: 'Schedule', icon: <ScheduleIcon />, key: 'S' },
    { id: 'notes' as const, label: 'Notes', icon: <NotesIcon />, key: 'E' },
  ]
  return (
    <div role="radiogroup" aria-label="Show" data-tour="screen" className="flex h-9 w-full shrink-0 rounded-full bg-control p-0.5 shadow-[0_0_0_0.5px_var(--line)] md:h-8 md:w-auto">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={screen === o.id}
          title={`${o.label} (${o.key})`}
          onClick={() => onScreen(o.id)}
          className={clsx(
            'relative flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] transition-colors duration-200 md:flex-none',
            screen === o.id ? 'text-ink' : 'text-ink-2 hover:text-ink',
          )}
        >
          {screen === o.id && (
            <motion.span
              layoutId="screen-pill"
              className="absolute inset-0 rounded-full bg-[var(--card)] shadow-[0_1px_3px_rgba(0,0,0,0.12),0_0_0_0.5px_var(--line)]"
              transition={{ type: 'spring', bounce: 0, duration: 0.35 }}
            />
          )}
          <span className="relative z-10">{o.icon}</span>
          <span className="relative z-10">{o.label}</span>
        </button>
      ))}
    </div>
  )
}
