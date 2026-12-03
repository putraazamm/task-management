import { useCallback, useMemo, useRef, useState } from 'react'
import { MotionConfig, motion } from 'motion/react'
import type { ColumnId, Priority, Tag, Task } from './types'
import { COLUMNS } from './types'
import { CURRENT_USER, TEAM } from './lib/sampleData'
import { useBoard, usePersistBoard } from './lib/useBoard'
import { Board } from './components/Board'
import { Header, type SortMode } from './components/Header'
import { NewTaskDialog } from './components/NewTaskDialog'

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 }
const dueTime = (t: Task) => (t.dueAt ? new Date(t.dueAt).getTime() : Infinity)

const comparators: Record<SortMode, (a: Task, b: Task) => number> = {
  priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || dueTime(a) - dueTime(b),
  due: (a, b) => dueTime(a) - dueTime(b) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
}

export default function App() {
  const [board, setBoard] = useBoard()
  const [dragging, setDragging] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [sortMode, setSortMode] = useState<SortMode | null>(null)
  const scrollToColumnRef = useRef<((id: ColumnId) => void) | null>(null)

  usePersistBoard(board, dragging)

  const knownTags = useMemo(() => {
    const map = new Map<string, Tag>()
    for (const c of COLUMNS) for (const t of board[c.id]) for (const tag of t.tags) map.set(tag.label.toLowerCase(), tag)
    return [...map.values()]
  }, [board])

  /** Re-orders every column once; cards can still be dragged freely afterwards. */
  const sortBoard = (mode: SortMode) => {
    setSortMode(mode)
    setBoard((prev) => {
      const next = { ...prev }
      for (const c of COLUMNS) next[c.id] = [...prev[c.id]].sort(comparators[mode])
      return next
    })
  }

  const closeDialog = useCallback(() => setDialogOpen(false), [])

  const createTask = (draft: Omit<Task, 'id'>) => {
    const id = crypto.randomUUID()
    setBoard((prev) => ({ ...prev, backlog: [...prev.backlog, { ...draft, id }] }))
    setDialogOpen(false)
    // Bring the new card into view once the dialog has faded out.
    setTimeout(() => {
      scrollToColumnRef.current?.('backlog')
      document
        .querySelector(`[data-task-id="${id}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 280)
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-dvh flex-col overflow-hidden">
        <Header userName={CURRENT_USER} sortMode={sortMode} onSort={sortBoard} />
        <Board
          board={board}
          setBoard={setBoard}
          onDraggingChange={setDragging}
          scrollToColumnRef={scrollToColumnRef}
        />
      </div>

      <motion.button
        type="button"
        aria-label="New task"
        onClick={() => setDialogOpen(true)}
        initial={{ scale: 0, opacity: 0 }}
        animate={{ scale: 1, opacity: dragging ? 0.3 : 1 }}
        whileHover={{ scale: 1.06 }}
        whileTap={{ scale: 0.9 }}
        transition={{ type: 'spring', stiffness: 400, damping: 22, delay: 0.15 }}
        className="fixed right-5 bottom-[max(20px,env(safe-area-inset-bottom))] z-40 grid size-14 place-items-center rounded-full bg-fab text-fab-ink shadow-[0_8px_24px_rgba(0,0,0,0.25)] md:right-8 md:bottom-8 md:size-16"
      >
        <svg viewBox="0 0 24 24" className="size-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M12 5v14M5 12h14" />
        </svg>
      </motion.button>

      <NewTaskDialog
        open={dialogOpen}
        onClose={closeDialog}
        onCreate={createTask}
        team={TEAM}
        currentUser={CURRENT_USER}
        knownTags={knownTags}
      />
    </MotionConfig>
  )
}
