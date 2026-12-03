import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import type { ColumnId, Priority, Tag, Task, ViewMode } from './types'
import { COLUMNS } from './types'
import { AccountContext, useAccountState, useSession, type Account } from './lib/account'
import { useTheme, type ThemePref } from './lib/theme'
import { useBoard } from './lib/useBoard'
import { filterBoard, getRange, rangeLabel, shiftAnchor } from './lib/range'
import { allTasks, locate, removeTask, subtaskStats, upsertTask } from './lib/boardOps'
import { attachmentPath, deleteFile } from './lib/attachments'
import { BoardContext } from './lib/boardContext'
import { useMediaQuery } from './lib/useMediaQuery'
import { Board } from './components/Board'
import { Header, type SortMode, type ViewOption } from './components/Header'
import { filterByPerson, type BoardView } from './lib/people'
import { Sheet, SheetView } from './components/Sheet'
import { TaskForm, type TaskDraft } from './components/TaskForm'
import { TaskDetail } from './components/TaskDetail'
import { Toaster, toast } from './components/Toaster'
import { SettingsPanel } from './components/Settings'
import { Login, Splash } from './components/Login'
import { WelcomeIntro, consumeIntroFlag } from './components/WelcomeIntro'
import type { Session } from '@supabase/supabase-js'

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 }
const dueTime = (t: Task) => (t.dueAt ? new Date(t.dueAt).getTime() : Infinity)

const comparators: Record<SortMode, (a: Task, b: Task) => number> = {
  priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || dueTime(a) - dueTime(b),
  due: (a, b) => dueTime(a) - dueTime(b) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
}

type Modal =
  | { kind: 'create'; id: string }
  | { kind: 'settings' }
  | { kind: 'view'; id: string }
  | { kind: 'edit'; id: string }
  | null

/** Sign-in gate: login screen → loading → board. */
export default function App() {
  const [theme, setTheme] = useTheme()
  const { session, loading } = useSession()
  // Welcome intro after signing in (flag survives the Google redirect).
  const [intro, setIntro] = useState(consumeIntroFlag)
  const [boardReady, setBoardReady] = useState(false)
  const onIntroDone = useCallback(() => setIntro(false), [])
  const onBoardReady = useCallback(() => setBoardReady(true), [])
  const onSigningIn = useCallback((on: boolean) => {
    setBoardReady(false)
    setIntro(on)
  }, [])

  return (
    <MotionConfig reducedMotion="user">
      {loading ? (
        <Splash />
      ) : session ? (
        <SignedIn key={session.user.id} session={session} theme={theme} onTheme={setTheme} onReady={onBoardReady} />
      ) : (
        <Login onSigningIn={onSigningIn} />
      )}
      <AnimatePresence>
        {intro && session && <WelcomeIntro key="intro" ready={boardReady} onDone={onIntroDone} />}
      </AnimatePresence>
      <Toaster />
    </MotionConfig>
  )
}

function SignedIn({
  session,
  theme,
  onTheme,
  onReady,
}: {
  session: Session
  theme: ThemePref
  onTheme: (t: ThemePref) => void
  onReady: () => void
}) {
  const account = useAccountState(session)
  const blocked = account.missingProfile || account.loadError
  useEffect(() => {
    if (blocked) onReady()
  }, [blocked, onReady])

  if (account.missingProfile || account.loadError) {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <p className="text-[17px]">
            {account.loadError ? 'Couldn’t load your team. Check your connection.' : 'You no longer have access to this board. Ask an admin if this is a mistake.'}
          </p>
          <button type="button" onClick={() => (account.loadError ? location.reload() : account.signOut())} className="mt-4 text-accent hover:underline">
            {account.loadError ? 'Try again' : 'Sign out'}
          </button>
        </div>
      </div>
    )
  }
  if (!account.ready) return <Splash />

  return (
    <AccountContext.Provider value={account}>
      <BoardApp account={account} theme={theme} setTheme={onTheme} onReady={onReady} />
    </AccountContext.Provider>
  )
}

function BoardApp({
  account,
  theme,
  setTheme,
  onReady,
}: {
  account: Account
  theme: ThemePref
  setTheme: (t: ThemePref) => void
  onReady: () => void
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const { board, setBoard, loaded } = useBoard(draggingId !== null)
  useEffect(() => {
    if (loaded) onReady()
  }, [loaded, onReady])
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

  // ----- Whose board -----
  // Admins start on everyone's tasks; teammates on their own (read-only for others').
  const [view, setView] = useState<BoardView>(() => (account.isAdmin ? 'all' : 'me'))
  const views = useMemo<ViewOption[]>(
    () => [
      { id: 'all', label: 'Everyone' },
      { id: 'me', label: 'My tasks', member: account.me },
      ...account.members.filter((m) => m.id !== account.me.id).map((m) => ({ id: m.id, label: m.name, member: m })),
    ],
    [account.members, account.me],
  )
  // A teammate who was removed while you were viewing their board → back to yours.
  useEffect(() => {
    if (!views.some((v) => v.id === view)) setView('me')
  }, [views, view])

  const visible = useMemo(
    () => filterBoard(filterByPerson(board, view, account.me.id), range, draggingId ?? undefined),
    [board, view, account.me.id, range, draggingId],
  )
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
  const { canMoveTask } = account
  const ctx = useMemo(() => ({ openTask, range, subtasks, canMove: canMoveTask }), [openTask, range, subtasks, canMoveTask])

  // Deep link (?task=…&file=…) from "Copy link": open that task and preview the file.
  const [linkedPreview, setLinkedPreview] = useState<string | undefined>()
  useEffect(() => {
    if (!loaded) return
    const params = new URLSearchParams(location.search)
    const taskId = params.get('task')
    if (!taskId) return
    history.replaceState(null, '', location.pathname)
    if (locate(board, taskId)) {
      setModal({ kind: 'view', id: taskId })
      setLinkedPreview(params.get('file') ?? undefined)
    } else {
      toast('That task no longer exists')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once, after tasks load
  }, [loaded])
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

  const createTask = (id: string, draft: TaskDraft, column: ColumnId) => {
    setBoard((prev) => upsertTask(prev, { ...draft, id }, column))
    setModal(null)
    reveal(draft.dueAt)
    // Make sure the new card is on the board being shown.
    if (view !== 'all') {
      const shown = view === 'me' ? account.me.id : view
      if (draft.assigneeId !== shown) setView(draft.assigneeId === account.me.id ? 'me' : draft.assigneeId)
    }
    // Bring the new card into view once the window has faded out.
    setTimeout(() => {
      scrollToColumnRef.current?.(column)
      document.querySelector(`[data-task-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, 320)
  }

  const saveTask = (id: string, draft: TaskDraft, column: ColumnId) => {
    const before = locate(board, id)?.task
    const kept = new Set(draft.attachments?.map((a) => a.id))
    // Links have no stored file; only files need deleting.
    before?.attachments?.filter((a) => !kept.has(a.id) && !a.url).forEach((a) => deleteFile(attachmentPath(id, a.id)))
    setBoard((prev) => upsertTask(prev, { ...draft, id }, column))
    setModal({ kind: 'view', id })
    reveal(draft.dueAt)
  }

  const deleteTask = (id: string) => {
    locate(board, id)?.task.attachments?.filter((a) => !a.url).forEach((a) => deleteFile(attachmentPath(id, a.id)))
    setBoard((prev) => removeTask(prev, id))
    setModal(null)
  }

  const parentOptions = (selfId?: string) =>
    allTasks(board).filter((t) => t.id !== selfId && !t.parentId)

  const formProps = {
    knownTags,
    onClose: closeModal,
  }

  if (!loaded) return <Splash />

  return (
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
            views={views}
            view={view}
            onView={setView}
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
          onClick={() => setModal({ kind: 'create', id: crypto.randomUUID() })}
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
              defaultAssigneeId={account.isAdmin && view !== 'all' && view !== 'me' ? view : account.me.id}
              parentOptions={parentOptions()}
              taskId={modal.id}
              onSubmit={(draft, column) => createTask(modal.id, draft, column)}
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
                  taskId={taskModal.id}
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
      </BoardContext.Provider>
  )
}
