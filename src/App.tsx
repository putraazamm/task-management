import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import type { ColumnId, Priority, Tag, Task, ViewMode } from './types'
import { COLUMNS } from './types'
import { AccountContext, useAccountState, useSession, type Account } from './lib/account'
import { parseAppearance, useAppearance, type Appearance } from './lib/theme'
import { ignoreShortcut } from './lib/shortcuts'
import { Tour, type TourStep } from './components/Tour'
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
import { Cheer, ConfirmDone, fireConfetti, randomCheer, type CheerData } from './components/Celebrate'
import { SelectionBar } from './components/SelectionBar'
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
  const [appearance, saveAppearance] = useAppearance()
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
        <SignedIn
          key={session.user.id}
          session={session}
          appearance={appearance}
          onAppearance={saveAppearance}
          introPlaying={intro}
          onReady={onBoardReady}
          onGreeting={setGreeting}
        />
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
  appearance,
  onAppearance,
  introPlaying,
  onReady,
  onGreeting,
}: {
  session: Session
  appearance: Appearance
  onAppearance: (a: Appearance) => void
  introPlaying: boolean
  onReady: () => void
  onGreeting: (g: Greeting) => void
}) {
  const account = useAccountState(session)
  const name = account.ready ? account.me.name : null
  const welcomed = session.user.user_metadata?.welcomed === true
  // Bring back the look saved on the account (e.g. after signing out, or on a new device).
  const accountLook = parseAppearance(session.user.user_metadata?.appearance)
  useEffect(() => {
    if (accountLook) onAppearance(accountLook)
  }, [accountLook?.theme, accountLook?.background, onAppearance])
  // Tutorial plays once per person (existing accounts included); remembered on the account.
  const [tourDone] = useState(() => session.user.user_metadata?.tour_done === true)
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
      <BoardApp
        account={account}
        appearance={appearance}
        onAppearance={onAppearance}
        introPlaying={introPlaying}
        tourDone={tourDone}
        onReady={onReady}
      />
    </AccountContext.Provider>
  )
}

function BoardApp({
  account,
  appearance,
  onAppearance,
  introPlaying,
  tourDone,
  onReady,
}: {
  account: Account
  appearance: Appearance
  onAppearance: (a: Appearance) => void
  introPlaying: boolean
  tourDone: boolean
  onReady: () => void
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null)
  /** Card dropped into Done, waiting for "Are you sure?" — saving stays paused meanwhile. */
  const [pendingDone, setPendingDone] = useState<{ taskIds: string[]; before: BoardData } | null>(null)
  const [cheer, setCheer] = useState<CheerData | null>(null)
  // ----- Selecting several cards -----
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const toggleSelect = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])
  const clearSelection = useCallback(() => setSelected((prev) => (prev.size ? new Set() : prev)), [])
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
        new Set([...(draggingId ? [draggingId] : []), ...(pendingDone?.taskIds ?? [])]),
      ),
    [board, department, view, account.me.id, range, draggingId, pendingDone],
  )
  // Cards that leave the screen (other board, period or department; deleted) stop being selected.
  // Not mid-drag: the cards riding along are briefly off the board then.
  useEffect(() => {
    if (draggingId || pendingDone) return
    setSelected((prev) => {
      if (!prev.size) return prev
      const shown = new Set(COLUMNS.flatMap((c) => visible[c.id].map((t) => t.id)))
      const next = new Set([...prev].filter((id) => shown.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [visible, draggingId, pendingDone])

  /** "Move to" from the selection bar */
  const moveSelected = (to: ColumnId) => {
    // Keep their order on the board.
    const ids = allTasks(board).map((t) => t.id).filter((id) => selected.has(id))
    const moving = ids.filter((id) => locate(board, id)?.column !== to)
    if (!moving.length) return
    setBoard((prev) => moving.reduce((b, id) => {
      const found = locate(b, id)
      return found ? upsertTask(b, found.task, to) : b
    }, prev))
    clearSelection()
    if (to === 'done') setPendingDone({ taskIds: moving, before: board })
    else toast(`Moved ${moving.length} ${moving.length === 1 ? 'task' : 'tasks'} to ${COLUMNS.find((c) => c.id === to)?.title}`)
    scrollToColumnRef.current?.(to)
  }
  const selectedColumns = useMemo(() => {
    const cols = new Set(COLUMNS.flatMap((c) => (board[c.id].some((t) => selected.has(t.id)) ? [c.id] : [])))
    // Disable a column only when everything selected is already there.
    return new Set(cols.size === 1 ? cols : [])
  }, [board, selected])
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
  const ctx = useMemo(
    () => ({ openTask, range, subtasks, canMove: canMoveTask, selected, toggleSelect, clearSelection }),
    [openTask, range, subtasks, canMoveTask, selected, toggleSelect, clearSelection],
  )
  // Esc clears the selection (when no window or alert is open).
  useEffect(() => {
    if (!selected.size || modal || pendingDone) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !draggingId && clearSelection()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, modal, pendingDone, draggingId, clearSelection])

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

  const pendingTitle = pendingDone
    ? pendingDone.taskIds.length > 1
      ? `these ${pendingDone.taskIds.length} tasks`
      : `“${locate(board, pendingDone.taskIds[0])?.task.title ?? 'this task'}”`
    : null
  const confirmDone = useCallback(() => {
    if (!pendingDone) return
    const n = pendingDone.taskIds.length
    const detail = n > 1 ? `${n} tasks are done` : `“${locate(board, pendingDone.taskIds[0])?.task.title ?? 'Task'}” is done`
    setPendingDone(null) // resumes saving
    fireConfetti()
    setCheer({ id: Date.now(), text: randomCheer(), detail })
  }, [pendingDone, board])
  const cancelDone = useCallback(() => {
    if (!pendingDone) return
    setBoard(pendingDone.before) // back exactly where it was; nothing was saved
    setPendingDone(null)
  }, [pendingDone, setBoard])
  const clearCheer = useCallback(() => setCheer(null), [])

  // ----- Tutorial -----
  const [tourOpen, setTourOpen] = useState(false)
  const tourStarted = useRef(tourDone)
  useEffect(() => {
    // First time: once the welcome has faded and nothing else is open.
    if (tourStarted.current || introPlaying || !loaded || modal) return
    const t = setTimeout(() => {
      tourStarted.current = true
      setTourOpen(true)
    }, 700)
    return () => clearTimeout(t)
  }, [introPlaying, loaded, modal])
  const finishTour = useCallback(() => {
    setTourOpen(false)
    if (!tourDone) void supabase.auth.updateUser({ data: { tour_done: true } })
  }, [tourDone])
  const tourSteps = useMemo<TourStep[]>(
    () => [
      { id: 'hello', title: 'Quick tour', body: `Hi ${account.me.name}! Let me show you around Taskie. It takes less than a minute.` },
      { id: 'settings', target: ['[data-tour="settings"]'], title: 'You & Settings', body: 'Tap your photo for Settings: name, photo, password, light or dark look, background, and keyboard shortcuts.' },
      { id: 'department', target: ['[data-tour="department"]'], title: 'Departments', body: 'Switch between your company’s departments. Each one has its own board.' },
      { id: 'people', target: ['[data-tour="people"]'], title: 'Whose board', body: 'See everyone’s tasks, just yours, or one teammate’s. Other people’s boards are view-only.' },
      { id: 'timeframe', target: ['[data-tour="timeframe"]'], title: 'Day, Week, Month', body: 'How much time the board shows. Unfinished tasks carry over into the next day, week or month.' },
      { id: 'date', target: ['[data-tour="date"]'], title: 'Pick a date', body: 'Tap the date to choose from a calendar. The arrows on each side step back and forward.' },
      { id: 'today', target: ['[data-tour="today"]'], title: 'Today', body: 'Lost in time? Jump back to today, this week or this month.' },
      { id: 'sort', target: ['[data-tour="sort"]'], title: 'Sort', body: 'Line up every column by priority or by due date.' },
      { id: 'columns', target: ['[data-tour="column-tabs"]', '[data-column="todo"] > header'], title: 'Columns', body: 'Tasks travel left to right: Backlog → To Do → In Progress → Review → Done.' },
      { id: 'card', target: ['[data-task-id]'], title: 'Tasks', body: 'Drag a card to another column (on a phone, press and hold first). Tap it to see all its details.' },
      { id: 'select', target: ['[data-task-id] [role="checkbox"]'], title: 'Move several at once', body: 'Tick this circle, or Shift + click cards, to select a few and move them together.' },
      { id: 'done', target: ['[data-tab="done"]', '[data-column="done"] > header'], title: 'Done!', body: 'Finished a task? Drop it in Done. We’ll double-check with you, then celebrate.' },
      { id: 'new', target: ['[data-tour="new"]'], title: 'New task', body: 'Create a task here, or just press N on your keyboard.' },
      { id: 'bye', title: 'You’re all set!', body: 'You can watch this again any time from Settings → Help.' },
    ],
    [account.me.name],
  )

  // ----- Keyboard shortcuts (listed in Settings) -----
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {})
  shortcutRef.current = (e) => {
    if (modal || tourOpen || pendingDone || draggingId || ownerOpen || ignoreShortcut(e)) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (k === 'n') setModal({ kind: 'create', id: crypto.randomUUID() })
    else if (k === 't') goToday(viewMode)
    else if (k === 'd' || k === 'w' || k === 'm') {
      setDirection(0)
      setViewMode(k === 'd' ? 'day' : k === 'w' ? 'week' : 'month')
    } else if (k === 'ArrowLeft' || k === 'ArrowRight') shift(k === 'ArrowLeft' ? -1 : 1)
    else return
    e.preventDefault()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => shortcutRef.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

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
            onMovedToDone={(taskIds, before) => setPendingDone({ taskIds, before })}
            scrollToColumnRef={scrollToColumnRef}
          />
        </div>

        <motion.button
          type="button"
          aria-label="New task"
          data-tour="new"
          onClick={() => setModal({ kind: 'create', id: crypto.randomUUID() })}
          initial={{ scale: 0, opacity: 0 }}
          // Out of the way while the selection bar is up
          animate={{ scale: selected.size ? 0 : 1, opacity: selected.size ? 0 : draggingId ? 0.3 : 1 }}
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
              appearance={appearance}
              onAppearance={onAppearance}
              onReplayTour={() => {
                setModal(null)
                setTimeout(() => setTourOpen(true), 350)
              }}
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
        <SelectionBar count={selected.size} disabled={selectedColumns} onMove={moveSelected} onClear={clearSelection} />
        <ConfirmDone title={pendingTitle} onConfirm={confirmDone} onCancel={cancelDone} />
        <Cheer cheer={cheer} onDone={clearCheer} />
        <AnimatePresence>{tourOpen && <Tour key="tour" steps={tourSteps} onFinish={finishTour} />}</AnimatePresence>
      </BoardContext.Provider>
  )
}
