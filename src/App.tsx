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
import { filterByDepartment, filterByPerson, type BoardView } from './lib/people'
import { OwnerDashboard } from './components/OwnerDashboard'
import { Sheet, SheetView } from './components/Sheet'
import { TaskForm, type TaskDraft } from './components/TaskForm'
import { TaskDetail } from './components/TaskDetail'
import { Toaster, toast } from './components/Toaster'
import { SettingsPanel } from './components/Settings'
import { Login, Splash } from './components/Login'
import { WelcomeIntro, consumeIntroFlag, type Greeting } from './components/WelcomeIntro'
import { supabase } from './lib/supabase'
import { Cheer, ConfirmDone, fireConfetti, randomCheer } from './components/Celebrate'
import type { Board as BoardData } from './types'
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
  const [greeting, setGreeting] = useState<Greeting | null>(null)
  const onBoardReady = useCallback(() => setBoardReady(true), [])
  const onSigningIn = useCallback((on: boolean) => {
    setBoardReady(false)
    setGreeting(null)
    setIntro(on)
  }, [])
  // The "Welcome to Taskie" greeting plays once; after that it's "Welcome back".
  useEffect(() => {
    if (intro && greeting?.firstTime) void supabase.auth.updateUser({ data: { welcomed: true } })
  }, [intro, greeting])

  return (
    <MotionConfig reducedMotion="user">
      {loading ? (
        <Splash />
      ) : session ? (
        <SignedIn key={session.user.id} session={session} theme={theme} onTheme={setTheme} onReady={onBoardReady} onGreeting={setGreeting} />
      ) : (
        <Login onSigningIn={onSigningIn} />
      )}
      <AnimatePresence>
        {intro && session && <WelcomeIntro key="intro" greeting={greeting} ready={boardReady} onDone={onIntroDone} />}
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
  onGreeting,
}: {
  session: Session
  theme: ThemePref
  onTheme: (t: ThemePref) => void
  onReady: () => void
  onGreeting: (g: Greeting) => void
}) {
  const account = useAccountState(session)
  const name = account.ready ? account.me.name : null
  const welcomed = session.user.user_metadata?.welcomed === true
  useEffect(() => {
    if (name !== null) onGreeting({ name, firstTime: !welcomed })
    // `welcomed` flips during the intro; keep the first answer
  }, [name, onGreeting])
  const blocked = account.noAccess || account.loadError
  useEffect(() => {
    if (blocked) onReady()
  }, [blocked, onReady])

  if (account.noAccess || account.loadError) {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <p className="text-[17px]">
            {account.loadError
              ? 'Couldn’t load your team. Check your connection.'
              : 'You don’t have access to Taskie right now. Your account may have been removed, or your company’s access is paused. Ask your admin if this is a mistake.'}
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
  /** Card dropped into Done, waiting for "Are you sure?" — saving stays paused meanwhile. */
  const [pendingDone, setPendingDone] = useState<{ taskId: string; before: BoardData } | null>(null)
  const [cheer, setCheer] = useState<{ id: number; text: string; title: string } | null>(null)
  const { board, setBoard, loaded } = useBoard(draggingId !== null || pendingDone !== null)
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
  const goToday = (mode: ViewMode) => {
    setDirection(range.start.getTime() > Date.now() ? -1 : 1)
    setViewMode(mode)
    setAnchor(new Date())
  }
  const pickDate = (d: Date) => {
    setDirection(d < range.start ? -1 : 1)
    setAnchor(d)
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
  // ----- Department board -----
  // Teammates see their own department; admins can switch between all of them.
  const [department, setDepartment] = useState(() => account.me.departmentId ?? account.departments[0]?.id ?? '')
  useEffect(() => {
    // Department deleted/renamed away, or a teammate moved to another one → follow it.
    const valid = account.departments.some((d) => d.id === department)
    const home = account.me.departmentId ?? account.departments[0]?.id ?? ''
    if (!account.isAdmin && department !== home) setDepartment(home)
    else if (!valid) setDepartment(home)
  }, [account.departments, account.me.departmentId, account.isAdmin, department])

  const [view, setView] = useState<BoardView>(() => (account.isAdmin ? 'all' : 'me'))
  const [ownerOpen, setOwnerOpen] = useState(false)
  const views = useMemo<ViewOption[]>(
    () => [
      { id: 'all', label: 'Everyone' },
      { id: 'me', label: 'My tasks', member: account.me },
      // People in this department, plus admins (who can be given tasks anywhere).
      ...account.members
        .filter((m) => m.id !== account.me.id && (m.departmentId === department || m.role === 'admin'))
        .map((m) => ({ id: m.id, label: m.name, member: m })),
    ],
    [account.members, account.me, department],
  )
  // A teammate who was removed while you were viewing their board → back to yours.
  useEffect(() => {
    if (!views.some((v) => v.id === view)) setView('me')
  }, [views, view])

  const visible = useMemo(
    () =>
      filterBoard(
        filterByPerson(filterByDepartment(board, department), view, account.me.id),
        range,
        draggingId ?? pendingDone?.taskId,
      ),
    [board, department, view, account.me.id, range, draggingId, pendingDone],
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

  const pendingTitle = pendingDone ? (locate(board, pendingDone.taskId)?.task.title ?? null) : null
  const confirmDone = useCallback(() => {
    if (!pendingDone) return
    const title = locate(board, pendingDone.taskId)?.task.title ?? 'Task'
    setPendingDone(null) // resumes saving
    fireConfetti()
    setCheer({ id: Date.now(), text: randomCheer(), title })
  }, [pendingDone, board])
  const cancelDone = useCallback(() => {
    if (!pendingDone) return
    setBoard(pendingDone.before) // back exactly where it was; nothing was saved
    setPendingDone(null)
  }, [pendingDone, setBoard])
  const clearCheer = useCallback(() => setCheer(null), [])

  if (!loaded) return <Splash />

  return (
      <BoardContext.Provider value={ctx}>
        <div className="flex h-dvh flex-col overflow-hidden">
          <Header
            me={account.me}
            companyName={account.company.name}
            departments={account.departments}
            department={department}
            onDepartment={account.isAdmin ? setDepartment : undefined}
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
            onPick={pickDate}
            range={range}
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
            onMovedToDone={(taskId, before) => setPendingDone({ taskId, before })}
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
              departmentId={department}
              parentOptions={parentOptions()}
              taskId={modal.id}
              onSubmit={(draft, column) => createTask(modal.id, draft, column)}
              onCancel={closeModal}
            />
          )}
          {modal?.kind === 'settings' && (
            <SettingsPanel
              onClose={closeModal}
              theme={theme}
              onTheme={setTheme}
              onOpenOwner={account.isOwner ? () => {
                setModal(null)
                setOwnerOpen(true)
              } : undefined}
            />
          )}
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
        <AnimatePresence>
          {ownerOpen && <OwnerDashboard key="owner" onClose={() => setOwnerOpen(false)} />}
        </AnimatePresence>
        <ConfirmDone title={pendingDone ? (pendingTitle ?? 'this task') : null} onConfirm={confirmDone} onCancel={cancelDone} />
        <Cheer cheer={cheer} onDone={clearCheer} />
      </BoardContext.Provider>
  )
}
