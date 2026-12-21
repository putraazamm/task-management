import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { Calendar, calendarSurface, type CalendarSkin } from './Calendar'
import { PICKER, formatDay, fromYmd, toYmd } from '../lib/dates'

const CAL_W = 316
const CAL_H = 372

/**
 * A date field that opens the picker people know from their device:
 * iPhone / iPad / Android → the system picker; Mac → Apple-style calendar; Windows → Windows 11 calendar.
 */
export function DateField({
  value,
  onChange,
  label,
  min,
  span,
  placeholder = 'Choose a date',
  className,
}: {
  /** YYYY-MM-DD, or '' for none */
  value: string
  onChange: (ymd: string) => void
  /** Accessible name, e.g. "Start date" */
  label: string
  min?: string
  /** Tint these days in the calendar (e.g. the whole schedule while choosing its end) */
  span?: { start: string; end: string }
  placeholder?: string
  className?: string
}) {
  const shown = value ? formatDay(fromYmd(value)) : placeholder
  const text = <span className={clsx('truncate tabular-nums', !value && 'text-ink-3')}>{shown}</span>

  if (PICKER === 'native') {
    // The real system picker: an invisible date input laid over the field opens it on tap.
    return (
      <span className={clsx('relative flex min-h-6 items-center', className)}>
        {text}
        <input
          type="date"
          aria-label={label}
          value={value}
          min={min}
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
          // 16px stops iOS zooming in on focus.
          style={{ fontSize: 16 }}
        />
      </span>
    )
  }
  return (
    <PopoverDateField value={value} onChange={onChange} label={label} min={min} span={span} skin={PICKER} className={className}>
      {text}
    </PopoverDateField>
  )
}

function PopoverDateField({
  value,
  onChange,
  label,
  min,
  span,
  skin,
  className,
  children,
}: {
  value: string
  onChange: (ymd: string) => void
  label: string
  min?: string
  span?: { start: string; end: string }
  skin: CalendarSkin
  className?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; above: boolean } | null>(null)

  // Place it under the field (or above when there's no room), anchored to the field.
  useLayoutEffect(() => {
    if (!open) return
    const r = triggerRef.current!.getBoundingClientRect()
    const above = r.bottom + 8 + CAL_H > innerHeight && r.top - 8 - CAL_H > 0
    setPos({
      left: Math.max(8, Math.min(innerWidth - CAL_W - 8, r.left - 8)),
      top: above ? r.top - 8 - CAL_H : r.bottom + 8,
      above,
    })
  }, [open])

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      const t = e.target as Node
      if (!popRef.current?.contains(t) && !triggerRef.current?.contains(t)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Close just the calendar, not the window behind it.
      e.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    const away = () => setOpen(false)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('resize', away)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', away)
    }
  }, [open])

  const selected = value ? fromYmd(value) : null
  const today = new Date()
  const anchor = selected ?? (min ? fromYmd(min) : today)
  const win = skin === 'windows'

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`${label}: ${value ? formatDay(fromYmd(value)) : 'not set'}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={clsx('flex min-h-6 w-full items-center text-left text-[15px] text-ink outline-none', className)}
      >
        {children}
      </button>
      {createPortal(
        <AnimatePresence>
          {open && pos && (
            <motion.div
              ref={popRef}
              role="dialog"
              aria-label={label}
              // Apple: springs out of the field. Windows: the flyout slides in and fades, no scale.
              initial={win ? { opacity: 0, y: pos.above ? 8 : -8 } : { opacity: 0, scale: 0.94, y: pos.above ? 4 : -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={win ? { opacity: 0, transition: { duration: 0.1 } } : { opacity: 0, scale: 0.97, transition: { duration: 0.12 } }}
              transition={win ? { duration: 0.2, ease: [0, 0, 0, 1] } : { type: 'spring', stiffness: 500, damping: 34 }}
              style={{ left: pos.left, top: pos.top, transformOrigin: pos.above ? 'bottom left' : 'top left' }}
              className={clsx('fixed z-[70]', calendarSurface(skin))}
            >
              <Calendar
                mode="day"
                skin={skin}
                range={{ start: anchor, end: new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + (selected ? 1 : 0)) }}
                span={span ? { start: fromYmd(span.start), end: fromYmd(span.end) } : undefined}
                min={min ? fromYmd(min) : undefined}
                onPick={(d) => {
                  onChange(toYmd(d))
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}
