import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import confetti from 'canvas-confetti'

const CHEERS = [
  'Well done!',
  'Good job!',
  'Keep it going!',
  'Nailed it!',
  'Great work!',
  'You’re on a roll!',
  'One more down!',
  'Crushed it!',
  'Awesome!',
  'That’s how it’s done!',
]

let lastCheer = -1
/** A random cheer, never the same one twice in a row. */
export function randomCheer() {
  let i = Math.floor(Math.random() * CHEERS.length)
  if (i === lastCheer) i = (i + 1) % CHEERS.length
  lastCheer = i
  return CHEERS[i]
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Confetti bursting from the Done column (or the middle of the screen). */
export function fireConfetti() {
  if (reducedMotion()) return
  const col = document.querySelector<HTMLElement>('[data-column="done"]')?.getBoundingClientRect()
  const x = col ? (col.left + col.width / 2) / window.innerWidth : 0.5
  const y = col ? Math.min(0.6, Math.max(0.3, (col.top + col.height * 0.35) / window.innerHeight)) : 0.4
  const colors = ['#0a84ff', '#34c759', '#ffcc00', '#ff375f', '#af52de', '#ff9f0a']
  const base = { origin: { x, y }, colors, disableForReducedMotion: true, zIndex: 120 }
  confetti({ ...base, particleCount: 70, spread: 70, startVelocity: 38, scalar: 0.9 })
  setTimeout(() => confetti({ ...base, particleCount: 40, spread: 110, startVelocity: 28, decay: 0.92, scalar: 0.8 }), 160)
}

/** Big friendly cheer that springs in, then fades away. */
export interface CheerData {
  id: number
  text: string
  /** e.g. “Fix login bug” is done / 3 tasks are done */
  detail: string
}

export function Cheer({ cheer, onDone }: { cheer: CheerData | null; onDone: () => void }) {
  useEffect(() => {
    if (!cheer) return
    const t = setTimeout(onDone, 2200)
    return () => clearTimeout(t)
  }, [cheer, onDone])

  return createPortal(
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[18%] z-[110] flex justify-center px-6">
      <AnimatePresence>
        {cheer && (
          <motion.div
            key={cheer.id}
            initial={{ opacity: 0, scale: 0.7, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: -10, transition: { duration: 0.25 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 22 }}
            className="rounded-[22px] bg-[var(--sheet)] px-7 py-4 text-center shadow-[var(--shadow-lift)] backdrop-blur-2xl"
          >
            <p className="text-[26px] leading-tight font-semibold tracking-[-0.02em] text-ink md:text-[30px]">{cheer.text}</p>
            <p className="mt-1 max-w-[320px] truncate text-[13px] text-ink-2">{cheer.detail}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body,
  )
}

/** iOS-style alert asking to confirm card(s) dropped into Done. */
export function ConfirmDone({
  title,
  onConfirm,
  onCancel,
}: {
  /** What's being finished, already quoted: “Fix login bug” or these 3 tasks */
  title: string | null
  onConfirm: () => void
  onCancel: () => void
}) {
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (title === null) return
    setBusy(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [title, onCancel])

  return createPortal(
    <AnimatePresence>
      {title !== null && (
        <div className="fixed inset-0 z-[100] grid place-items-center px-8">
          <motion.div
            aria-hidden
            className="absolute inset-0 bg-black/25 backdrop-blur-[3px]"
            onClick={onCancel}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="done-title"
            aria-describedby="done-desc"
            initial={{ opacity: 0, scale: 1.12 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}
            className="relative w-full max-w-[300px] overflow-hidden rounded-[18px] bg-[var(--sheet)] text-center shadow-[var(--shadow-lift)] backdrop-blur-2xl"
          >
            <div className="px-5 pt-5 pb-4">
              <div className="mx-auto mb-2 grid size-10 place-items-center rounded-full bg-[color-mix(in_srgb,var(--p-low)_16%,transparent)] text-[var(--p-low)]">
                <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                </svg>
              </div>
              <h2 id="done-title" className="text-[17px] font-semibold">
                Mark as done?
              </h2>
              <p id="done-desc" className="mt-1 text-[13px] leading-snug text-ink-2">
                Are you sure you’re done with <span className="text-ink">{title}</span>?
              </p>
            </div>
            <div className="grid grid-cols-2 border-t border-[var(--line)] text-[17px]">
              <button
                type="button"
                onClick={onCancel}
                className="h-12 border-r border-[var(--line)] text-accent transition-colors hover:bg-control-hover active:bg-control-hover"
              >
                Not yet
              </button>
              <button
                type="button"
                autoFocus
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  onConfirm()
                }}
                className="h-12 font-semibold text-accent transition-colors hover:bg-control-hover active:bg-control-hover"
              >
                Confirm
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
