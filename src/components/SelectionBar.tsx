import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { COLUMNS, type ColumnId } from '../types'

/**
 * Floating bar while cards are selected: how many, "Move to…" a column, and clear.
 * Works the same on phones, where Shift-click doesn't exist.
 */
export function SelectionBar({
  count,
  /** Columns every selected card is already in (nothing to move there) */
  disabled,
  onMove,
  onClear,
}: {
  count: number
  disabled: ReadonlySet<ColumnId>
  onMove: (to: ColumnId) => void
  onClear: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!count) setOpen(false)
  }, [count])

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  return createPortal(
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          ref={ref}
          role="toolbar"
          aria-label="Selected tasks"
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.96, transition: { duration: 0.18 } }}
          transition={{ type: 'spring', stiffness: 480, damping: 34 }}
          className="fixed bottom-[max(20px,env(safe-area-inset-bottom))] left-1/2 z-50 -translate-x-1/2 flex h-14 items-center gap-1 rounded-full bg-[var(--sheet)] p-1.5 pl-5 shadow-[var(--shadow-lift)] backdrop-blur-2xl md:bottom-8"
        >
          <span className="mr-2 text-[14px] font-medium whitespace-nowrap tabular-nums" aria-live="polite">
            {count} selected
          </span>

          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="flex h-11 items-center gap-1.5 rounded-full bg-accent px-4 text-[14px] font-medium whitespace-nowrap text-white transition-transform active:scale-[0.97]"
            >
              Move to
              <svg viewBox="0 0 16 16" className="size-3.5 rotate-90" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M10 3.5 5.5 8l4.5 4.5" />
              </svg>
            </button>
            <AnimatePresence>
              {open && (
                <motion.div
                  role="menu"
                  initial={{ opacity: 0, scale: 0.95, y: 4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: 2, transition: { duration: 0.12 } }}
                  transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                  style={{ transformOrigin: 'bottom center' }}
                  className="absolute bottom-full left-1/2 mb-2 w-48 -translate-x-1/2 rounded-2xl bg-[var(--sheet)] p-1 shadow-[var(--shadow-lift)] backdrop-blur-xl"
                >
                  {COLUMNS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="menuitem"
                      disabled={disabled.has(c.id)}
                      onClick={() => {
                        setOpen(false)
                        onMove(c.id)
                      }}
                      className="flex w-full items-center rounded-xl px-3 py-2.5 text-left text-[14px] text-ink hover:bg-control-hover disabled:text-ink-3 disabled:hover:bg-transparent"
                    >
                      {c.title}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button
            type="button"
            aria-label="Clear selection"
            title="Clear selection (Esc)"
            onClick={onClear}
            className="grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-control-hover hover:text-ink"
          >
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
