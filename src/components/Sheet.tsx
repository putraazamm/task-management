import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useDragControls, type PanInfo } from 'motion/react'
import clsx from 'clsx'
import { useMediaQuery } from '../lib/useMediaQuery'

/**
 * Modal window: centred card on desktop, bottom sheet (swipe down to close) on phones.
 * Height animates smoothly when its content changes (e.g. details ⇄ edit).
 */
export function Sheet({
  open,
  onClose,
  labelledBy,
  children,
}: {
  open: boolean
  onClose: () => void
  labelledBy: string
  children: ReactNode
}) {
  const isPhone = useMediaQuery('(max-width: 767px)')
  const dragControls = useDragControls()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 120 || info.velocity.y > 600) onClose()
  }

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6">
          <motion.div
            aria-hidden
            onClick={onClose}
            className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-[10px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.32, 0.72, 0, 1] }}
          />
          <Panel
            isPhone={isPhone}
            labelledBy={labelledBy}
            dragControls={dragControls}
            onDragEnd={onDragEnd}
          >
            {isPhone && (
              <div
                onPointerDown={(e) => dragControls.start(e)}
                className="sticky top-0 z-10 flex cursor-grab touch-none justify-center pt-2 pb-1"
              >
                <span className="h-1.5 w-10 rounded-full bg-ink-3/50" />
              </div>
            )}
            {children}
          </Panel>
        </div>
      )}
    </AnimatePresence>
  )
}

function Panel({
  isPhone,
  labelledBy,
  dragControls,
  onDragEnd,
  children,
}: {
  isPhone: boolean
  labelledBy: string
  dragControls: ReturnType<typeof useDragControls>
  onDragEnd: (e: unknown, info: PanInfo) => void
  children: ReactNode
}) {
  const innerRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | 'auto'>('auto')

  useLayoutEffect(() => {
    const el = innerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const heightSpring = { type: 'spring', stiffness: 420, damping: 42 } as const

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      className={clsx(
        'relative w-full overflow-x-hidden overflow-y-auto overscroll-contain bg-[var(--sheet)] shadow-[var(--shadow-lift)] backdrop-blur-2xl',
        'max-h-[92dvh] rounded-t-[28px]',
        'md:max-h-[88dvh] md:max-w-[720px] md:rounded-[28px]',
      )}
      {...(isPhone
        ? {
            initial: { y: '100%' },
            animate: { y: 0, height },
            exit: { y: '100%' },
            transition: { type: 'spring', stiffness: 380, damping: 40, height: heightSpring },
            drag: 'y' as const,
            dragControls,
            dragListener: false,
            dragConstraints: { top: 0, bottom: 0 },
            dragElastic: { top: 0, bottom: 0.6 },
            onDragEnd,
          }
        : {
            initial: { opacity: 0, scale: 0.94, y: 12 },
            animate: { opacity: 1, scale: 1, y: 0, height },
            exit: { opacity: 0, scale: 0.96, y: 6, transition: { duration: 0.16 } },
            transition: { type: 'spring', stiffness: 420, damping: 34, height: heightSpring },
          })}
    >
      <div ref={innerRef} className="pb-[max(16px,env(safe-area-inset-bottom))] md:pb-0">
        {children}
      </div>
    </motion.div>
  )
}

/** Cross-fade between views inside a Sheet (details ⇄ edit, task ⇄ task). */
export function SheetView({ viewKey, children }: { viewKey: string; children: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={viewKey}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -4 }}
        transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

export function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Close"
      className="grid size-8 shrink-0 place-items-center rounded-full text-ink-2 transition-[background-color,transform] hover:bg-control-hover active:scale-90"
    >
      <svg viewBox="0 0 16 16" className="size-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
        <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
      </svg>
    </button>
  )
}
