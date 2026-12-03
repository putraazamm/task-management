import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'

type Listener = (message: string) => void
const listeners = new Set<Listener>()

/** Show a short confirmation pill at the bottom of the screen. */
export const toast = (message: string) => listeners.forEach((l) => l(message))

export function Toaster() {
  const [items, setItems] = useState<{ id: number; message: string }[]>([])

  useEffect(() => {
    let n = 0
    const add: Listener = (message) => {
      const id = ++n
      setItems((xs) => [...xs.slice(-2), { id, message }])
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 2200)
    }
    listeners.add(add)
    return () => {
      listeners.delete(add)
    }
  }, [])

  return createPortal(
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[max(24px,env(safe-area-inset-bottom))] z-[90] flex flex-col items-center gap-2"
    >
      <AnimatePresence>
        {items.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 500, damping: 34 }}
            className="rounded-full bg-fab px-4 py-2 text-[14px] text-fab-ink shadow-[var(--shadow-lift)]"
          >
            {t.message}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  )
}

/** Clipboard write that also works on plain-http LAN addresses (no navigator.clipboard there). */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}
