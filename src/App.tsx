import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MotionConfig, motion } from 'motion/react'
import type { ColumnId, Priority, Tag, Task, ViewMode } from './types'
import { COLUMNS } from './types'
import { AccountContext, useAccountState } from './lib/account'
import { useTheme } from './lib/theme'
import { useBoard, usePersistBoard } from './lib/useBoard'
import { filterBoard, getRange, rangeLabel, shiftAnchor } from './lib/range'
import { allTasks, locate, removeTask, subtaskStats, upsertTask } from './lib/boardOps'
import { deleteFile } from './lib/attachments'
import { BoardContext } from './lib/boardContext'
import { useMediaQuery } from './lib/useMediaQuery'
import { Board } from './components/Board'
import { Header, type SortMode } from './components/Header'
import { Sheet, SheetView } from './components/Sheet'
import { TaskForm, type TaskDraft } from './components/TaskForm'
import { TaskDetail } from './components/TaskDetail'
import { Toaster, toast } from './components/Toaster'
import { SettingsPanel } from './components/Settings'

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 }
const dueTime = (t: Task) => (t.dueAt ? new Date(t.dueAt).getTime() : Infinity)

const comparators: Record<SortMode, (a: Task, b: Task) => number> = {
  priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || dueTime(a) - dueTime(b),
  due: (a, b) => dueTime(a) - dueTime(b) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
}

type Modal =
  | { kind: 'create' }
  | { kind: 'settings' }
  | { kind: 'view'; id: string }
  | { kind: 'edit'; id: string }
  | null

export default function App() {
  const [board, setBoard] = useBoard()
  const account = useAccountState()
  const [theme, setTheme] = useTheme()
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [modal, setModal] = useState<Modal>(null)
  const [sortMode, setSortMode] = useState<SortMode | null>(null)
  const scrollToColumnRef = useRef<((id: ColumnId) => void) | null>(null)
  const isPhone = useMediaQuery('(max-width: 767px)')

  // ----- Time frame -----
  const [viewMode, setViewMode] = useState<ViewMode>('week')
  const [anchor, setAnchor] = useState(() => new Date())
  const [direction, setDirection] = useState(0)
  const range = useMemo(() => getRange(viewMode, anchor), [viewMode, anchor])
  const isCurrent = getRange(viewMode, new Date()).start.getTime() === range.start.getTime()

  const shift = (dir: number) => {
    setDirection(dir)
    setAnchor((a) => shiftAnchor(viewMode, a, dir))
  }
  const goToday = () => {
    setDirection(range.start.getTime() > Date.now() ? -1 : 1)
    setAnchor(new Date())
  }
  /** If a task is due after the period on screen, jump there so it doesn't vanish. */
  const reveal = (dueAt?: string) => {
    if (dueAt && new Date(dueAt).getTime() >= range.end.getTime()) {
      setDirection(1)
      setAnchor(new Date(dueAt))
    }
  }

  usePersistBoard(board, draggingId !== null)

  const visible = useMemo(() => filterBoard(board, range, draggingId ?? undefined), [board, range, draggingId])
  const subtasks = useMemo(() => subtaskStats(board), [board])

  const knownTags = useMemo(() => {
    const map = new Map<string, Tag>()
    for (const t of allTasks(board)) for (const tag of t.tags) map.set(tag.label.toLowerCase(), tag)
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

  // ----- Task window -----
  const openTask = useCallback((id: string) => setModal({ kind: 'view', id }), [])
  const closeModal = useCallback(() => setModal(null), [])
  const ctx = useMemo(() => ({ openTask, range, subtasks }), [openTask, range, subtasks])

  // Deep link (?task=…&file=…) from "Copy link": open that task and preview the file.
  const [linkedPreview, setLinkedPreview] = useState<string | undefined>()
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const taskId = params.get('task')
    if (!taskId) return
    history.replaceState(null, '', location.pathname)
    if (locate(board, taskId)) {
      setModal({ kind: 'view', id: taskId })
      setLinkedPreview(params.get('file') ?? undefined)
    } else {
      toast('That task isn’t available on this device yet')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on load
  }, [])
  // Forget the linked file once the window is closed (not on the initial render).
  const prevModal = useRef<Modal>(null)
  useEffect(() => {
    if (prevModal.current && !modal) setLinkedPreview(undefined)
    prevModal.current = modal
  }, [modal])

  const taskModal = modal && (modal.kind === 'view' || modal.kind === 'edit') ? modal : null
  const current = taskModal ? locate(board, taskModal.id) : undefined
  useEffect(() => {
    if (taskModal && !current) setModal(null)
  }, [taskModal, current])

  const createTask = (draft: TaskDraft, column: ColumnId) => {
    const id = crypto.randomUUID()
    setBoard((prev) => upsertTask(prev, { ...draft, id }, column))
    setModal(null)
    reveal(draft.dueAt)
    // Bring the new card into view once the window has faded out.
    setTimeout(() => {
      scrollToColumnRef.current?.(column)
      document.querySelector(`[data-task-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 320)
  }

  const saveTask = (id: string, draft: TaskDraft, column: ColumnId) => {
    const before = locate(board, id)?.task
    const kept = new Set(draft.attachments?.map((a) => a.id))
    before?.attachments?.filter((a) => !kept.has(a.id)).forEach((a) => deleteFile(a.id))
    setBoard((prev) => upsertTask(prev, { ...draft, id }, column))
    setModal({ kind: 'view', id })
    reveal(draft.dueAt)
  }

  const deleteTask = (id: string) => {
    locate(board, id)?.task.attachments?.forEach((a) => deleteFile(a.id))
    setBoard((prev) => removeTask(prev, id))
    setModal(null)
  }

  const parentOptions = (selfId?: string) =>
    allTasks(board).filter((t) => t.id !== selfId && !t.parentId)

  const formProps = {
    knownTags,
    onClose: closeModal,
  }

  return (
    <MotionConfig reducedMotion="user">
      <AccountContext.Provider value={account}>
      <BoardContext.Provider value={ctx}>
        <div className="flex h-dvh flex-col overflow-hidden">
          <Header
            me={account.me}
            org={account.org}
            onOpenSettings={() => setModal({ kind: 'settings' })}
            mode={viewMode}
            onMode={(m) => {
              setDirection(0)
              setViewMode(m)
            }}
            label={rangeLabel(viewMode, range, isPhone)}
            direction={direction}
            onShift={shift}
            onToday={goToday}
            isCurrent={isCurrent}
            sortMode={sortMode}
            onSort={sortBoard}
          />
          <Board
            board={board}
            visible={visible}
            setBoard={setBoard}
            onDraggingChange={setDraggingId}
            scrollToColumnRef={scrollToColumnRef}
          />
        </div>

        <motion.button
          type="button"
          aria-label="New task"
          onClick={() => setModal({ kind: 'create' })}
          initial={{ scale: 0, opacity: 0 }}
          animate={{ scale: 1, opacity: draggingId ? 0.3 : 1 }}
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.9 }}
          transition={{ type: 'spring', stiffness: 400, damping: 22, delay: 0.15 }}
          className="fixed right-5 bottom-[max(20px,env(safe-area-inset-bottom))] z-40 grid size-14 place-items-center rounded-full bg-fab text-fab-ink shadow-[0_8px_24px_rgba(0,0,0,0.25)] md:right-8 md:bottom-8 md:size-16"
        >
          <svg viewBox="0 0 24 24" className="size-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
        </motion.button>

        <Sheet open={modal !== null} onClose={closeModal} labelledBy="task-sheet-title">
          {modal?.kind === 'create' && (
            <TaskForm
              {...formProps}
              mode="create"
              initialColumn="backlog"
              parentOptions={parentOptions()}
              onSubmit={createTask}
              onCancel={closeModal}
            />
          )}
          {modal?.kind === 'settings' && <SettingsPanel onClose={closeModal} theme={theme} onTheme={setTheme} />}
          {taskModal && current && (
            <SheetView viewKey={`${taskModal.kind}:${taskModal.id}`}>
              {taskModal.kind === 'view' ? (
                <TaskDetail
                  task={current.task}
                  column={current.column}
                  board={board}
                  range={range}
                  onEdit={() => setModal({ kind: 'edit', id: taskModal.id })}
                  onClose={closeModal}
                  onOpenTask={openTask}
                  onDelete={() => deleteTask(taskModal.id)}
                  initialPreview={linkedPreview}
                />
              ) : (
                <TaskForm
                  {...formProps}
                  mode="edit"
                  initial={current.task}
                  initialColumn={current.column}
                  parentOptions={parentOptions(taskModal.id)}
                  onSubmit={(draft, column) => saveTask(taskModal.id, draft, column)}
                  onCancel={() => setModal({ kind: 'view', id: taskModal.id })}
                />
              )}
            </SheetView>
          )}
        </Sheet>
        <Toaster />
      </BoardContext.Provider>
      </AccountContext.Provider>
    </MotionConfig>
  )
}
