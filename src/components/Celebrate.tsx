import { useEffect } from 'react'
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
