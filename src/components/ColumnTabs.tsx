import { useEffect, useRef } from 'react'
import { motion } from 'motion/react'
import clsx from 'clsx'
import { COLUMNS, type Board } from '../types'

/** iOS-style segmented indicator shown on phones, one column per screen. */
export function ColumnTabs({
  board,
  active,
  onSelect,
}: {
  board: Board
  active: number
  onSelect: (index: number) => void
}) {
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = navRef.current
    const tab = nav?.children[active] as HTMLElement | undefined
    if (!nav || !tab) return
    nav.scrollTo({ left: tab.offsetLeft - nav.clientWidth / 2 + tab.offsetWidth / 2, behavior: 'smooth' })
  }, [active])

  return (
    <nav
      ref={navRef}
      aria-label="Columns"
      data-tour="column-tabs"
      className="scroll-none -mx-4 mb-3 flex gap-1 overflow-x-auto px-4 md:hidden"
    >
      {COLUMNS.map((c, i) => (
        <button
          key={c.id}
          type="button"
          onClick={() => onSelect(i)}
          data-tab={c.id}
          aria-current={i === active}
          className={clsx(
            'relative shrink-0 rounded-full px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors duration-200',
            i === active ? 'text-ink' : 'text-ink-2',
          )}
        >
          {i === active && (
            <motion.span
              layoutId="column-tab-pill"
              className="absolute inset-0 rounded-full bg-control shadow-[0_0_0_0.5px_var(--line)]"
              transition={{ type: 'spring', stiffness: 500, damping: 38 }}
            />
          )}
          <span className="relative">
            {c.title} <span className="text-ink-3 tabular-nums">{board[c.id].length}</span>
          </span>
        </button>
      ))}
    </nav>
  )
}
