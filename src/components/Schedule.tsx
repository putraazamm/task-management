import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, animate, motion, useMotionValue, useTransform, type MotionValue } from 'motion/react'
import clsx from 'clsx'
import { COLUMNS, type Board, type ColumnId, type Member, type Task, type ViewMode } from '../types'
import type { Range } from '../lib/range'
import { addDays, addDaysYmd, daysBetween, formatSpan, fromYmd, plural, spanDays, toYmd } from '../lib/dates'
import { PRIORITY_COLOR } from './TaskCard'
import { Avatar } from './Avatar'

/** Critically damped: settles without wobble (Apple's default for UI that moves). */
const SETTLE = { type: 'spring', bounce: 0, duration: 0.4 } as const
const ROW_H = 48
const HEAD_H = 52

/** Soft limit: the further past it, the less it follows (like iOS scrolling past the end). */
const rubberband = (over: number, dim: number, c = 0.55) => (over * dim * c) / (dim + c * Math.abs(over))

function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    setW(el.clientWidth)
    return () => ro.disconnect()
  }, [ref])
  return w
}

export interface ScheduleProps {
  /** Tasks for this department and person (not limited to the period) */
  board: Board
  range: Range
  mode: ViewMode
  isPhone: boolean
  /** Direction of the last period change, for the slide */
  direction: number
  canEdit: (t: Task) => boolean
  member: (id: string) => Member | undefined
  onOpen: (id: string) => void
  onReschedule: (id: string, startOn: string, endOn: string) => void
  /** New task already on the schedule, starting this day */
  onNew: (startOn: string) => void
}

/**
 * The schedule: tasks as bars on a day-by-day timeline (a Gantt chart), grouped by status.
 * Drag a bar to move it, drag its ends to change the start or end. Bars follow the pointer 1:1,
 * snap to whole days, and settle with a spring that carries on at the speed you let go.
 */
export function Schedule({ board, range, mode, isPhone, direction, canEdit, member, onOpen, onReschedule, onNew }: ScheduleProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const width = useWidth(scroller)
  const left = isPhone ? 120 : 248
  const days = useMemo(() => {
    const n = daysBetween(range.start, range.end)
    return Array.from({ length: n }, (_, i) => addDays(range.start, i))
  }, [range])
  const minDay = mode === 'month' ? (isPhone ? 34 : 38) : isPhone ? 46 : 64
  const dayW = Math.max(minDay, Math.floor(((width || 800) - left) / days.length))
  const timelineW = dayW * days.length
  const today = toYmd(new Date())
  const rangeStart = toYmd(range.start)
  const rangeEnd = toYmd(addDays(range.end, -1))

  const groups = useMemo(() => {
    const out: { column: ColumnId; title: string; tasks: Task[] }[] = []
    let unscheduled = 0
    for (const c of COLUMNS) {
      const tasks = board[c.id]
        .filter((t) => {
          if (!t.startOn || !t.endOn) {
            unscheduled++
            return false
          }
          return t.startOn <= rangeEnd && t.endOn >= rangeStart
        })
        .sort((a, b) => a.startOn!.localeCompare(b.startOn!) || a.endOn!.localeCompare(b.endOn!) || a.title.localeCompare(b.title))
      if (tasks.length) out.push({ column: c.id, title: c.title, tasks })
    }
    return { list: out, unscheduled }
  }, [board, rangeStart, rangeEnd])
  const count = groups.list.reduce((n, g) => n + g.tasks.length, 0)

  // Today line: where "now" falls in the period.
  const now = new Date()
  const todayX = now >= range.start && now < range.end ? ((now.getTime() - range.start.getTime()) / 86400000) * dayW : null

  // Bring today into view when the period opens (month view on a phone scrolls sideways).
  useEffect(() => {
    if (todayX !== null && scroller.current) scroller.current.scrollLeft = Math.max(0, todayX - dayW * 2)
    // only when the period changes
  }, [rangeStart])

  const hover = useHoverTip(member)
  // Scrolling the timeline moves bars out from under the tooltip.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    el.addEventListener('scroll', hover.hide, { passive: true })
    return () => el.removeEventListener('scroll', hover.hide)
  }, [hover.hide])

  let rowIndex = 0
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-[max(12px,env(safe-area-inset-bottom))] md:px-8 md:pb-6 lg:px-[6%]">
      <div
        ref={scroller}
        data-tour="schedule"
        className="scroll-thin relative min-h-0 flex-1 overflow-auto overscroll-contain rounded-[22px] bg-column"
      >
        <AnimatePresence initial={false} mode="popLayout" custom={direction}>
          <motion.div
            key={rangeStart + mode}
            custom={direction}
            variants={{
              enter: (d: number) => ({ opacity: 0, x: d * 24 }),
              center: { opacity: 1, x: 0 },
              exit: (d: number) => ({ opacity: 0, x: d * -24, transition: { duration: 0.15 } }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={SETTLE}
            className="relative min-h-full overflow-x-clip"
            style={{ width: left + timelineW }}
          >
            {/* Day grid behind everything: weekend tint, day lines, today line */}
            <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left, width: timelineW }}>
              {days.map((d, i) => {
                const weekend = d.getDay() === 0 || d.getDay() === 6
                return (
                  <div
                    key={i}
                    className={clsx('absolute inset-y-0 border-l border-[var(--line)]', weekend && 'bg-[color-mix(in_srgb,var(--ink)_3%,transparent)]')}
                    style={{ left: i * dayW, width: dayW }}
                  />
                )
              })}
              {todayX !== null && <div className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-accent/70" style={{ left: todayX }} />}
            </div>

            {/* Day header */}
            <div className="sticky top-0 z-30 flex border-b border-[var(--line)] bg-[color-mix(in_srgb,var(--column)_82%,transparent)] backdrop-blur-xl" style={{ height: HEAD_H }}>
              <div className="sticky left-0 z-10 flex shrink-0 items-end bg-[var(--column)] px-4 pb-2 text-[12px] font-medium text-ink-2" style={{ width: left }}>
                {plural(count, 'task')}
              </div>
              {days.map((d, i) => {
                const ymd = toYmd(d)
                const isToday = ymd === today
                const first = d.getDate() === 1 || i === 0
                return (
                  <div key={i} className="flex shrink-0 flex-col items-center justify-end pb-1.5" style={{ width: dayW }}>
                    <span className={clsx('text-[10px] font-medium tracking-wide uppercase', isToday ? 'text-accent' : 'text-ink-3')}>
                      {mode === 'month' ? d.toLocaleDateString('en-GB', { weekday: 'narrow' }) : d.toLocaleDateString('en-GB', { weekday: 'short' })}
                    </span>
                    <span
                      className={clsx(
                        'mt-0.5 grid h-6 min-w-6 place-items-center rounded-full px-1 text-[13px] tabular-nums',
                        isToday ? 'bg-accent font-semibold text-white' : 'text-ink',
                      )}
                    >
                      {first && mode === 'week' && dayW > 56 ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : d.getDate()}
                    </span>
                  </div>
                )
              })}
            </div>

            {groups.list.map((g) => (
              <section key={g.column} aria-label={g.title}>
                <div className="sticky left-0 z-10 flex h-8 items-end overflow-hidden border-r border-[var(--line)] bg-[var(--column)] px-4 pb-1 text-[11px] font-medium tracking-[0.06em] whitespace-nowrap text-ink-2 uppercase" style={{ width: left }}>
                  <span className="truncate">{g.title}</span>
                  <span className="ml-1.5 text-ink-3 tabular-nums">{g.tasks.length}</span>
                </div>
                {g.tasks.map((t) => {
                  const i = rowIndex++
                  const who = member(t.assigneeId)
                  return (
                    <div key={t.id} className="relative flex" style={{ height: ROW_H }}>
                      <button
                        type="button"
                        onClick={() => onOpen(t.id)}
                        className="sticky left-0 z-20 flex shrink-0 items-center gap-2.5 border-r border-[var(--line)] bg-[var(--column)] px-4 text-left hover:bg-[color-mix(in_srgb,var(--ink)_4%,var(--column))]"
                        style={{ width: left }}
                      >
                        {!isPhone && <Avatar member={who} size={22} />}
                        <span className={clsx('min-w-0 flex-1 truncate text-[14px]', g.column === 'done' ? 'text-ink-2 line-through decoration-ink-3' : 'text-ink')}>{t.title}</span>
                      </button>
                      <div className="relative shrink-0" style={{ width: timelineW }}>
                        <Bar
                          task={t}
                          column={g.column}
                          rangeStart={rangeStart}
                          dayW={dayW}
                          today={today}
                          editable={canEdit(t)}
                          tipBelow={i === 0}
                          onOpen={onOpen}
                          onReschedule={onReschedule}
                          onHover={hover.show}
                          onUnhover={hover.hide}
                        />
                      </div>
                    </div>
                  )
                })}
              </section>
            ))}

            {count === 0 && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...SETTLE, delay: 0.1 }}
                className="sticky left-0 flex flex-col items-center px-6 pt-16 pb-10 text-center"
                style={{ width: Math.min(width || 360, left + timelineW) }}
              >
                <span className="mb-3 grid size-12 place-items-center rounded-2xl bg-[var(--card)] text-accent shadow-[var(--shadow-card)]">
                  <svg viewBox="0 0 20 20" className="size-6" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden>
                    <path d="M3 5h8M6 10h9M4 15h6" strokeWidth="2.4" />
                  </svg>
                </span>
                <p className="text-[17px] font-medium">Nothing scheduled {mode === 'month' ? 'this month' : 'this week'}</p>
                <p className="mt-1 max-w-[320px] text-[14px] text-ink-2">Turn on “Show on schedule” in a task to plan it here with a start and end date.</p>
                <button
                  type="button"
                  onClick={() => onNew(today >= rangeStart && today <= rangeEnd ? today : rangeStart)}
                  className="mt-4 h-10 rounded-full bg-fab px-4 text-[14px] text-fab-ink transition-transform active:scale-[0.97]"
                >
                  New scheduled task
                </button>
              </motion.div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <AssigneeTip tip={hover.tip} />
      {groups.unscheduled > 0 && (
        <p className="mt-2 px-1 pr-20 text-[12px] text-ink-3 md:pr-24">
          {plural(groups.unscheduled, 'task')} on this board {groups.unscheduled === 1 ? 'isn’t' : 'aren’t'} on the schedule. Open one and turn on “Show on schedule”.
        </p>
      )}
    </div>
  )
}

type DragKind = 'move' | 'start' | 'end'

/** One task's bar. Drags follow the pointer exactly and snap to whole days on release. */
function Bar({
  task,
  column,
  rangeStart,
  dayW,
  today,
  editable,
  tipBelow,
  onOpen,
  onReschedule,
  onHover,
  onUnhover,
}: {
  task: Task
  column: ColumnId
  rangeStart: string
  dayW: number
  today: string
  editable: boolean
  tipBelow: boolean
  onOpen: (id: string) => void
  onReschedule: (id: string, startOn: string, endOn: string) => void
  /** Show who it's assigned to; `x` is the pointer (null when focused by keyboard) */
  onHover: (task: Task, bar: DOMRect, x: number | null) => void
  onUnhover: () => void
}) {
  const startOn = task.startOn!
  const endOn = task.endOn!
  const len = spanDays(startOn, endOn)
  const offset = daysBetween(fromYmd(rangeStart), fromYmd(startOn))
  const INSET = 3
  const targetLeft = offset * dayW + INSET
  const targetWidth = len * dayW - INSET * 2

  const x = useMotionValue(targetLeft)
  const w = useMotionValue(targetWidth)
  // Keep the title readable when the bar starts before the period.
  const textPad = useTransform(x, (v) => Math.max(10, -v + 10))
  const released = useRef({ x: 0, w: 0 })
  const drag = useRef<{
    kind: DragKind
    pointerId: number
    x0: number
    y0: number
    l0: number
    w0: number
    active: boolean
    moved: boolean
    touch: boolean
    timer?: number
    hist: { t: number; x: number }[]
    delta: number
  } | null>(null)
  const [active, setActive] = useState(false)
  const [preview, setPreview] = useState<{ start: string; end: string } | null>(null)
  const elRef = useRef<HTMLDivElement>(null)

  // Settle on the dates: from wherever the bar is right now, carrying the release speed.
  useEffect(() => {
    if (drag.current?.active) return
    const v = released.current
    released.current = { x: 0, w: 0 }
    const a = animate(x, targetLeft, { ...SETTLE, velocity: v.x })
    const b = animate(w, targetWidth, { ...SETTLE, velocity: v.w })
    return () => {
      a.stop()
      b.stop()
    }
  }, [targetLeft, targetWidth])

  // Once a touch drag has started, stop the page from scrolling under the finger.
  useEffect(() => {
    const el = elRef.current
    if (!el) return
    const block = (e: TouchEvent) => drag.current?.active && e.cancelable && e.preventDefault()
    el.addEventListener('touchmove', block, { passive: false })
    return () => el.removeEventListener('touchmove', block)
  }, [])

  const datesFor = (kind: DragKind, d: number) => {
    if (kind === 'move') return { start: addDaysYmd(startOn, d), end: addDaysYmd(endOn, d) }
    if (kind === 'start') return { start: addDaysYmd(startOn, Math.min(d, len - 1)), end: endOn }
    return { start: startOn, end: addDaysYmd(endOn, Math.max(d, -(len - 1))) }
  }

  const begin = (kind: DragKind) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    onUnhover()
    // Grabbed mid-flight: start from where it is on screen, not where it was heading.
    x.stop()
    w.stop()
    const touch = e.pointerType === 'touch'
    const state = {
      kind,
      pointerId: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      l0: x.get(),
      w0: w.get(),
      active: false,
      moved: false,
      touch,
      hist: [{ t: performance.now(), x: e.clientX }],
      delta: 0,
      timer: undefined as number | undefined,
    }
    drag.current = state
    if (editable && touch) {
      // Phones: press and hold to pick the bar up, so a normal swipe still scrolls.
      state.timer = window.setTimeout(() => {
        if (drag.current !== state || state.moved) return
        activate()
        navigator.vibrate?.(12)
      }, 260)
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== state.pointerId) return
      const dx = ev.clientX - state.x0
      const dist = Math.hypot(dx, ev.clientY - state.y0)
      if (!state.active) {
        if (dist > (touch ? 8 : 4)) state.moved = true
        if (!editable || touch) return
        if (Math.abs(dx) < 4) return
        activate()
      }
      ev.preventDefault()
      apply(dx)
      state.hist.push({ t: performance.now(), x: ev.clientX })
      if (state.hist.length > 6) state.hist.shift()
    }
    const finish = (ev: PointerEvent, cancelled = false) => {
      if (ev.pointerId !== state.pointerId) return
      cleanup()
      window.clearTimeout(state.timer)
      if (!state.active) {
        if (!cancelled && !state.moved) onOpen(task.id)
        drag.current = null
        return
      }
      const dx = ev.clientX - state.x0
      // Release speed (px/s) from the last few moves, handed to the settle spring.
      const h = state.hist
      const first = h.find((p) => performance.now() - p.t < 100) ?? h[0]
      const last = h[h.length - 1]
      const dt = (last.t - first.t) / 1000
      const v = !cancelled && dt > 0 ? (last.x - first.x) / dt : 0
      const d = cancelled ? 0 : Math.round(dx / dayW)
      released.current = { x: kind === 'end' ? 0 : v, w: kind === 'move' ? 0 : kind === 'end' ? v : -v }
      drag.current = null
      setActive(false)
      setPreview(null)
      const next = datesFor(kind, d)
      if (next.start === startOn && next.end === endOn) {
        // Same days: glide back into place.
        const rv = released.current
        released.current = { x: 0, w: 0 }
        animate(x, targetLeft, { ...SETTLE, velocity: rv.x })
        animate(w, targetWidth, { ...SETTLE, velocity: rv.w })
      } else onReschedule(task.id, next.start, next.end)
    }
    const up = (ev: PointerEvent) => finish(ev)
    const cancel = (ev: PointerEvent) => finish(ev, true)
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !state.active) return
      ev.preventDefault()
      ev.stopPropagation()
      finish(new PointerEvent('pointercancel', { pointerId: state.pointerId }), true)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', esc, true)
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', esc, true)

    function activate() {
      state.active = true
      setActive(true)
      setPreview({ start: startOn, end: endOn })
      try {
        elRef.current?.setPointerCapture(state.pointerId)
      } catch {
        /* pointer already gone */
      }
    }

    function apply(dx: number) {
      const minW = dayW - INSET * 2
      if (kind === 'move') x.set(state.l0 + dx)
      else if (kind === 'end') {
        const raw = state.w0 + dx
        w.set(raw >= minW ? raw : minW - rubberband(minW - raw, dayW))
      } else {
        const raw = state.w0 - dx
        const nw = raw >= minW ? raw : minW - rubberband(minW - raw, dayW)
        w.set(nw)
        x.set(state.l0 + state.w0 - nw)
      }
      const d = Math.round(dx / dayW)
      if (d !== state.delta) {
        state.delta = d
        setPreview(datesFor(kind, d))
        // A light tick each time it crosses into another day (Android; iPhone has no web haptics).
        if (state.touch) navigator.vibrate?.(4)
      }
    }
  }

  const late = column !== 'done' && endOn < today
  const done = column === 'done'
  const color = PRIORITY_COLOR[task.priority]
  const label = `${task.title}, ${formatSpan(startOn, endOn)}, ${plural(len, 'day')}`
  const shownSpan = preview ?? { start: startOn, end: endOn }

  const nudge = (e: React.KeyboardEvent) => {
    if (!editable || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    e.stopPropagation()
    const d = e.key === 'ArrowLeft' ? -1 : 1
    // ←/→ move it; Shift changes the end; Alt changes the start.
    const next = datesFor(e.shiftKey ? 'end' : e.altKey ? 'start' : 'move', d)
    if (next.start !== startOn || next.end !== endOn) onReschedule(task.id, next.start, next.end)
  }

  return (
    <motion.div
      ref={elRef}
      data-schedule-bar={task.id}
      style={{ x, width: w }}
      animate={{ scale: active ? 1.03 : 1, zIndex: active ? 15 : 1 }}
      transition={{ type: 'spring', bounce: 0, duration: 0.25 }}
      className={clsx('no-callout absolute top-[9px] left-0 h-[30px] touch-pan-x touch-pan-y', active && 'cursor-grabbing')}
      onContextMenu={(e) => editable && e.preventDefault()}
    >
      <button
        type="button"
        aria-label={label}
        aria-roledescription={editable ? 'Scheduled task. Arrow keys move it, Shift changes the end' : 'Scheduled task'}
        onPointerDown={begin('move')}
        onPointerEnter={(e) => e.pointerType !== 'touch' && !drag.current && onHover(task, e.currentTarget.getBoundingClientRect(), e.clientX)}
        onPointerLeave={onUnhover}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && onHover(task, e.currentTarget.getBoundingClientRect(), null)}
        onBlur={onUnhover}
        onClick={(e) => e.detail === 0 && onOpen(task.id)}
        onKeyDown={nudge}
        className={clsx(
          'relative flex size-full items-center overflow-hidden rounded-[9px] text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-accent',
          editable ? (active ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-pointer',
          active ? 'shadow-[var(--shadow-lift)]' : 'shadow-[var(--shadow-card)]',
          late && 'ring-[1.5px] ring-[var(--p-high)] ring-inset',
        )}
        style={{
          background: done ? 'var(--card)' : `color-mix(in srgb, ${color} 20%, var(--card))`,
        }}
      >
        <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: done ? 'var(--ink-3)' : color }} />
        <motion.span style={{ paddingLeft: textPad }} className={clsx('flex min-w-0 items-center gap-1.5 truncate pr-2', done ? 'text-ink-2' : 'font-medium text-ink')}>
          {done && (
            <svg viewBox="0 0 16 16" className="size-3 shrink-0 text-[var(--p-low)]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          )}
          <span className="truncate">{task.title}</span>
        </motion.span>
      </button>

      {editable && (
        <>
          <Handle side="start" onPointerDown={begin('start')} />
          <Handle side="end" onPointerDown={begin('end')} />
        </>
      )}

      <DragTip show={active} below={tipBelow} span={shownSpan} anchor={elRef} x={x} w={w} />
    </motion.div>
  )
}

/** Grab the start or end of a bar to change it. A small grip appears on hover. */
function Handle({ side, onPointerDown }: { side: 'start' | 'end'; onPointerDown: (e: React.PointerEvent) => void }) {
  return (
    <span
      aria-hidden
      onPointerDown={onPointerDown}
      className={clsx(
        'group/handle absolute inset-y-0 z-10 flex w-3 cursor-ew-resize items-center justify-center',
        side === 'start' ? '-left-1' : '-right-1',
      )}
    >
      <span className="h-3.5 w-[3px] rounded-full bg-ink/40 opacity-0 transition-opacity duration-150 group-hover/handle:opacity-100 [@media(hover:none)]:hidden" />
    </span>
  )
}

/** While dragging: the dates it will land on, floating over the bar. */
function DragTip({
  show,
  below,
  span,
  anchor,
  x,
  w,
}: {
  show: boolean
  below: boolean
  span: { start: string; end: string }
  anchor: React.RefObject<HTMLDivElement | null>
  x: MotionValue<number>
  w: MotionValue<number>
}) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useEffect(() => {
    if (!show) return
    const place = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (r) setPos({ left: r.left + r.width / 2, top: below ? r.bottom + 8 : r.top - 8 })
    }
    place()
    const a = x.on('change', place)
    const b = w.on('change', place)
    return () => {
      a()
      b()
    }
  }, [show, below, anchor, x, w])

  return createPortal(
    <AnimatePresence>
      {show && pos && (
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.12 } }}
          transition={{ type: 'spring', bounce: 0, duration: 0.25 }}
          style={{ left: pos.left, top: pos.top, transformOrigin: below ? 'top center' : 'bottom center' }}
          className={clsx(
            'pointer-events-none fixed z-[80] -translate-x-1/2 rounded-full bg-fab px-3 py-1 text-[12px] font-medium whitespace-nowrap text-fab-ink tabular-nums shadow-[var(--shadow-lift)]',
            !below && '-translate-y-full',
          )}
        >
          {formatSpan(span.start, span.end)} · {plural(spanDays(span.start, span.end), 'day')}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

// ---------- Hover tooltip: who the task is assigned to ----------

interface Tip {
  task: Task
  assignee?: Member
  assigner?: Member
  /** Point the tooltip hangs from (viewport px) */
  x: number
  y: number
  below: boolean
}

/** Waits a moment before showing (like macOS); once one is up, the next bar shows straight away. */
function useHoverTip(member: (id: string) => Member | undefined) {
  const [tip, setTip] = useState<Tip | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const lastShown = useRef(0)
  const memberRef = useRef(member)
  memberRef.current = member

  const api = useMemo(
    () => ({
      show(task: Task, bar: DOMRect, x: number | null) {
        window.clearTimeout(timer.current)
        // Point at the pointer along the bar (or its middle for keyboard focus), above it if there's room.
        const px = Math.min(bar.right - 12, Math.max(bar.left + 12, x ?? bar.left + bar.width / 2))
        const below = bar.top < 120
        const next: Tip = {
          task,
          assignee: memberRef.current(task.assigneeId),
          assigner: task.assignerId !== task.assigneeId ? memberRef.current(task.assignerId) : undefined,
          x: Math.min(innerWidth - 120, Math.max(120, px)),
          y: below ? bar.bottom + 10 : bar.top - 10,
          below,
        }
        const warm = performance.now() - lastShown.current < 500
        timer.current = window.setTimeout(() => setTip(next), warm ? 0 : 380)
      },
      hide() {
        window.clearTimeout(timer.current)
        setTip((prev) => {
          if (prev) lastShown.current = performance.now()
          return null
        })
      },
    }),
    [],
  )
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return { tip, ...api }
}

/** Bouncy ease-out: overshoots a touch, then settles. */
const POP = [0.34, 1.56, 0.64, 1] as const

function AssigneeTip({ tip }: { tip: Tip | null }) {
  const member = tip?.assignee
  return createPortal(
    <AnimatePresence>
      {tip && (
        <motion.div
          key="assignee-tip"
          role="tooltip"
          initial={{ opacity: 0, scale: 0.6, y: tip.below ? -6 : 6, left: tip.x, top: tip.y }}
          animate={{ opacity: 1, scale: 1, y: 0, left: tip.x, top: tip.y }}
          exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.12, ease: 'easeIn' } }}
          transition={{
            default: { duration: 0.34, ease: POP },
            opacity: { duration: 0.14, ease: 'easeOut' },
            // Sliding to the next bar: a soft spring, so it glides rather than jumps.
            left: { type: 'spring', bounce: 0.25, duration: 0.35 },
            top: { type: 'spring', bounce: 0.25, duration: 0.35 },
          }}
          style={{ transformOrigin: tip.below ? 'top center' : 'bottom center' }}
          className={clsx('pointer-events-none fixed z-[85] -translate-x-1/2', !tip.below && '-translate-y-full')}
        >
          <div className="relative flex items-center gap-2.5 rounded-2xl bg-[var(--sheet)] py-2 pr-3.5 pl-2 shadow-[var(--shadow-lift)] backdrop-blur-2xl">
            <Avatar member={member} size={28} />
            <div className="min-w-0">
              <p className="text-[10px] font-medium tracking-[0.06em] text-ink-3 uppercase">Assigned to</p>
              <p className="max-w-[200px] truncate text-[14px] leading-tight font-medium text-ink">{member?.name ?? 'Former teammate'}</p>
              {tip.assigner && <p className="max-w-[200px] truncate text-[12px] leading-tight text-ink-2">by {tip.assigner.name}</p>}
            </div>
            {/* the little point toward the bar */}
            <span
              aria-hidden
              className={clsx(
                'absolute left-1/2 size-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-[var(--sheet)]',
                tip.below ? '-top-1' : '-bottom-1',
              )}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
