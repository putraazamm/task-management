import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'

const INTRO_FLAG = 'taskie.intro'
/** How long the message stays fully visible */
const HOLD_MS = 1900
/** Never keep someone waiting on the intro if loading is slow */
const MAX_WAIT_MS = 6000

/** Google sign-in leaves the page; remember to play the intro when it comes back. */
export function markIntroForRedirect() {
  try {
    sessionStorage.setItem(INTRO_FLAG, '1')
  } catch {
    /* storage unavailable: skip the intro */
  }
}

export function consumeIntroFlag() {
  try {
    const set = sessionStorage.getItem(INTRO_FLAG) === '1'
    sessionStorage.removeItem(INTRO_FLAG)
    return set
  } catch {
    return false
  }
}

/**
 * Full-screen welcome shown right after signing in:
 * message fades in → holds → fades out → the board fades in underneath.
 * Waits for the board to be ready so there's no loading spinner in between.
 */
export function WelcomeIntro({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [showText, setShowText] = useState(true)
  const [textGone, setTextGone] = useState(false)

  useEffect(() => {
    const hold = setTimeout(() => setShowText(false), HOLD_MS)
    const max = setTimeout(onDone, MAX_WAIT_MS)
    return () => {
      clearTimeout(hold)
      clearTimeout(max)
    }
  }, [onDone])

  useEffect(() => {
    if (textGone && ready) onDone()
  }, [textGone, ready, onDone])

  return (
    <motion.div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] grid place-items-center bg-[var(--bg)] px-8"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.7, ease: [0.32, 0.72, 0, 1] } }}
    >
      <AnimatePresence onExitComplete={() => setTextGone(true)}>
        {showText && (
          <motion.div
            key="welcome"
            className="max-w-[560px] text-center"
            initial={{ opacity: 0, y: 10, filter: 'blur(10px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -6, filter: 'blur(8px)' }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          >
            <p className="text-[34px] leading-tight font-semibold tracking-[-0.025em] text-ink md:text-[44px]">
              Welcome to Taskie,
            </p>
            <motion.p
              className="mt-2 text-[19px] leading-snug text-ink-2 md:text-[22px]"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.35, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            >
              manage your tasks together with us!
            </motion.p>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
