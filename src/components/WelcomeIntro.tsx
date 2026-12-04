import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'

const INTRO_FLAG = 'taskie.intro'
/** How long the message stays fully visible */
const HOLD_MS = 2300
/** Start without the name if the profile is slow to load */
const NAME_WAIT_MS = 1500
/** Never keep someone waiting on the intro if loading is slow */
const MAX_WAIT_MS = 7500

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

export interface Greeting {
  name: string
  /** First sign-in since being invited */
  firstTime: boolean
}

/**
 * Full-screen welcome shown right after signing in:
 * first line fades in → second line fades in → hold → fade out → the board fades in underneath.
 * Waits for the board to be ready so there's no loading spinner in between.
 */
export function WelcomeIntro({ greeting, ready, onDone }: { greeting: Greeting | null; ready: boolean; onDone: () => void }) {
  const [started, setStarted] = useState(false)
  const [showText, setShowText] = useState(true)
  const [textGone, setTextGone] = useState(false)
  // Freeze the words once they appear, so they don't change mid-animation.
  const [words, setWords] = useState<Greeting | null>(null)

  useEffect(() => {
    if (started) return
    if (greeting) {
      setWords(greeting)
      setStarted(true)
      return
    }
    const t = setTimeout(() => setStarted(true), NAME_WAIT_MS)
    return () => clearTimeout(t)
  }, [greeting, started])

  useEffect(() => {
    const max = setTimeout(onDone, MAX_WAIT_MS)
    return () => clearTimeout(max)
  }, [onDone])

  useEffect(() => {
    if (!started) return
    const hold = setTimeout(() => setShowText(false), HOLD_MS)
    return () => clearTimeout(hold)
  }, [started])

  useEffect(() => {
    if (textGone && ready) onDone()
  }, [textGone, ready, onDone])

  const name = words?.name?.trim()
  const first = words ? words.firstTime : false
  const line1 = first ? `Welcome to Taskie${name ? `, ${name}` : ''}!` : `Welcome back${name ? `, ${name}` : ''}!`
  const line2 = first ? 'Manage your tasks with us!' : 'Let’s manage your tasks together!'

  return (
    <motion.div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] grid place-items-center bg-[var(--bg)] px-8"
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.7, ease: [0.32, 0.72, 0, 1] } }}
    >
      <AnimatePresence onExitComplete={() => setTextGone(true)}>
        {started && showText && (
          <motion.div
            key="welcome"
            className="max-w-[620px] text-center"
            initial={{ opacity: 0, y: 10, filter: 'blur(10px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -6, filter: 'blur(8px)' }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          >
            <p className="text-[34px] leading-tight font-semibold tracking-[-0.025em] text-ink md:text-[44px]">{line1}</p>
            <motion.p
              className="mt-2 text-[19px] leading-snug text-ink-2 md:text-[22px]"
              initial={{ opacity: 0, y: 6, filter: 'blur(6px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ delay: 0.75, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            >
              {line2}
            </motion.p>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
