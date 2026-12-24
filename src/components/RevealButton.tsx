import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'

/** Show / hide a password field's text. Returns the input type to use and the eye button. */
export function useReveal() {
  const [shown, setShown] = useState(false)
  return { type: shown ? 'text' : 'password', shown, toggle: () => setShown((s) => !s) }
}

/** The eye button that sits inside a password field. Keeps the caret in the field when tapped. */
export function RevealButton({ shown, onToggle, className }: { shown: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-label={shown ? 'Hide password' : 'Show password'}
      aria-pressed={shown}
      title={shown ? 'Hide password' : 'Show password'}
      // Don't steal focus from the field you're typing in.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onToggle}
      className={clsx('grid size-9 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-control-hover hover:text-ink active:scale-90', className)}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.svg
          key={shown ? 'open' : 'shut'}
          initial={{ opacity: 0, scale: 0.7 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.7, transition: { duration: 0.08 } }}
          transition={{ type: 'spring', bounce: 0.35, duration: 0.3 }}
          viewBox="0 0 20 20"
          className="size-[18px]"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          {shown ? (
            // eye.slash: visible now, tap to hide
            <>
              <path d="M3 3l14 14" />
              <path d="M8.3 4.6A8.4 8.4 0 0 1 10 4.4c4 0 6.8 3.3 7.6 5.6a8.6 8.6 0 0 1-2.2 3.3M5.4 6.2A8.7 8.7 0 0 0 2.4 10c.8 2.3 3.6 5.6 7.6 5.6 1.4 0 2.6-.4 3.7-1" />
              <path d="M8.2 8.3a2.5 2.5 0 0 0 3.5 3.5" />
            </>
          ) : (
            // eye: hidden now, tap to show
            <>
              <path d="M2.4 10c.8-2.3 3.6-5.6 7.6-5.6s6.8 3.3 7.6 5.6c-.8 2.3-3.6 5.6-7.6 5.6S3.2 12.3 2.4 10z" />
              <circle cx="10" cy="10" r="2.5" />
            </>
          )}
        </motion.svg>
      </AnimatePresence>
    </button>
  )
}
