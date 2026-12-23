import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import type { ColumnId, Priority, Tag, Task, ViewMode } from './types'
import { COLUMNS } from './types'
import { AccountContext, useAccountState, useSession, type Account } from './lib/account'
import { parseAppearance, useAppearance, type Appearance } from './lib/theme'
import { ignoreShortcut } from './lib/shortcuts'
import { Tour } from './components/Tour'
import { coveredBy, dueTour, fullTour, seenTours, type TourDef, type TourPlace } from './lib/tours'
import { useBoard } from './lib/useBoard'
import { filterBoard, getRange, rangeLabel, shiftAnchor } from './lib/range'
import { allTasks, locate, removeTask, subtaskStats, upsertTask } from './lib/boardOps'
import { attachmentPath, deleteFile } from './lib/attachments'
import { BoardContext } from './lib/boardContext'
import { useMediaQuery } from './lib/useMediaQuery'
import { Board } from './components/Board'
import { Header, type Screen, type SortMode, type ViewOption } from './components/Header'
import { NotesHome } from './components/notes/NotesHome'
import { NoteCanvas } from './components/notes/Canvas'
import { getNote, type Note } from './lib/notes'
import { filterByDepartment, filterByPerson, type BoardView } from './lib/people'
import { OwnerDashboard } from './components/OwnerDashboard'
import { Sheet, SheetView } from './components/Sheet'
import { TaskForm, type TaskDraft } from './components/TaskForm'
import { TaskDetail } from './components/TaskDetail'
import { Toaster, toast } from './components/Toaster'
import { SettingsPanel } from './components/Settings'
import { Login, NewPassword, Splash } from './components/Login'
import { WelcomeIntro, consumeIntroFlag, type Greeting } from './components/WelcomeIntro'
import { supabase } from './lib/supabase'
import { cancelAddingAccount, rememberProfile, setLabel, setRecoveringPassword, useAddingAccount, useRecoveringPassword, useSavedAccounts } from './lib/accounts'
import { Cheer, fireConfetti, randomCheer, type CheerData } from './components/Celebrate'
import { SelectionBar } from './components/SelectionBar'
import { Schedule } from './components/Schedule'
import { toYmd } from './lib/dates'
import type { Session } from '@supabase/supabase-js'

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 }
const dueTime = (t: Task) => (t.dueAt ? new Date(t.dueAt).getTime() : Infinity)

const comparators: Record<SortMode, (a: Task, b: Task) => number> = {
  priority: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || dueTime(a) - dueTime(b),
  due: (a, b) => dueTime(a) - dueTime(b) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
}

type Modal =
  | { kind: 'create'; id: string; scheduleFrom?: string }
  | { kind: 'settings' }
  | { kind: 'view'; id: string }
  | { kind: 'edit'; id: string }
  | null

/** Sign-in gate: login screen → loading → board. */
export default function App() {
  const [appearance, saveAppearance] = useAppearance()
  const { session, loading } = useSession()
  // "Add account" shows the sign-in screen while the current account stays signed in.
  const adding = useAddingAccount()
  // Opened the emailed reset link: choose a new password before anything else.
  const recovering = useRecoveringPassword()
  useEffect(() => {
    // An expired or used link signs nobody in: forget it, so a later normal sign-in isn't asked for a new password.
    if (!loading && !session && recovering) setRecoveringPassword(false)
  }, [loading, session, recovering])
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
      ) : session && recovering ? (
        <NewPassword onDone={() => setRecoveringPassword(false)} />
      ) : session && !adding ? (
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
        <Login
          onSigningIn={onSigningIn}
          adding={session ? { email: adding?.email, onCancel: cancelAddingAccount } : undefined}
          currentId={session?.user.id}
        />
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
  // Each tutorial plays once per person (existing accounts included); remembered on the account.
  const [toursSeen] = useState(() => seenTours(session.user.user_metadata))
  useEffect(() => {
    if (name !== null) onGreeting({ name, firstTime: !welcomed })
    // `welcomed` flips during the intro; keep the first answer
  }, [name, onGreeting])
  // Keep the account switcher's name, photo and label up to date.
  const saved = useSavedAccounts().find((a) => a.id === session.user.id)
  const myName = account.ready ? account.me.name : null
  const myAvatar = account.ready ? account.me.avatar : undefined
  useEffect(() => {
    if (myName !== null) rememberProfile(session.user.id, myName, myAvatar)
  }, [session.user.id, myName, myAvatar])
  const metaLabel = (session.user.user_metadata?.account_label as string | undefined) || undefined
  useEffect(() => {
    // A label given while this account was in the background goes onto the account now.
    if (saved && saved.label !== metaLabel) setLabel(session.user.id, saved.label, session.user.id)
    // once per account load
  }, [session.user.id])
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
        toursSeen={toursSeen}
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
  toursSeen,
  onReady,
}: {
  account: Account
  appearance: Appearance
  onAppearance: (a: Appearance) => void
  introPlaying: boolean
  toursSeen: ReadonlySet<string>
  onReady: () => void
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null)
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
  const { board, setBoard, loaded } = useBoard(draggingId !== null)
  useEffect(() => {
    if (loaded) onReady()
  }, [loaded, onReady])
  const [modal, setModal] = useState<Modal>(null)
  const [sortMode, setSortMode] = useState<SortMode | null>(null)
  const scrollToColumnRef = useRef<((id: ColumnId) => void) | null>(null)
  const isPhone = useMediaQuery('(max-width: 767px)')

  // ----- Board or schedule (remembered on this device) -----
  const [screen, setScreenState] = useState<Screen>(() => {
    try {
      const s = localStorage.getItem('taskie.screen')
      return s === 'schedule' || s === 'notes' ? s : 'board'
    } catch {
      return 'board'
    }
  })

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
  const setScreen = (next: Screen) => {
    setScreenState(next)
    try {
      localStorage.setItem('taskie.screen', next)
    } catch {
      /* not remembered */
    }
    // A one-day schedule isn't useful: show the week around it.
    if (next === 'schedule' && viewMode === 'day') setViewMode('week')
    if (next === 'schedule') setSelected((prev) => (prev.size ? new Set() : prev))
  }
  /** New task: from the schedule it starts on the schedule, today (or the first day shown). */
  // ----- Notes -----
  const [openNote, setOpenNote] = useState<Note | null>(null)
  const [newCanvas, setNewCanvas] = useState(0)
  const [notesChanged, setNotesChanged] = useState(0)
  /** Each open canvas gets its own address (?note=…), so Back closes it and links open it. */
  const showNote = useCallback((n: Note) => {
    setOpenNote(n)
    if (new URLSearchParams(location.search).get('note') !== n.id) history.pushState({ note: n.id }, '', `?note=${n.id}`)
  }, [])
  const closeNote = useCallback(() => {
    if (history.state?.note) history.back()
    else {
      history.replaceState(null, '', location.pathname)
      setOpenNote(null)
      setNotesChanged((n) => n + 1)
    }
  }, [])
  useEffect(() => {
    const onPop = () => {
      if (!history.state?.note) {
        setOpenNote(null)
        setNotesChanged((n) => n + 1)
      }
    }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])

  const newTask = () =>
    screen === 'notes' ? setNewCanvas((n) => n + 1) : setModal({
      kind: 'create',
      id: crypto.randomUUID(),
      scheduleFrom: screen === 'schedule' ? (isCurrent || viewMode === 'day' ? toYmd(new Date()) : toYmd(range.start)) : undefined,
    })
  const reschedule = (id: string, startOn: string, endOn: string) =>
    setBoard((prev) => {
      const found = locate(prev, id)
      return found ? upsertTask(prev, { ...found.task, startOn, endOn }, found.column) : prev
    })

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

  // This department and person, every period (the schedule shows its own dates).
  const personBoard = useMemo(
    () => filterByPerson(filterByDepartment(board, department), view, account.me.id),
    [board, department, view, account.me.id],
  )
  const visible = useMemo(
    () =>
      filterBoard(
        personBoard,
        range,
        new Set(draggingId ? [draggingId] : []),
      ),
    [personBoard, range, draggingId],
  )
  // Cards that leave the screen (other board, period or department; deleted) stop being selected.
  // Not mid-drag: the cards riding along are briefly off the board then.
  useEffect(() => {
    if (draggingId) return
    setSelected((prev) => {
      if (!prev.size) return prev
      const shown = new Set(COLUMNS.flatMap((c) => visible[c.id].map((t) => t.id)))
      const next = new Set([...prev].filter((id) => shown.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [visible, draggingId])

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
    if (to === 'done') celebrateDone(moving)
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
    if (!selected.size || modal) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !draggingId && clearSelection()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, modal, draggingId, clearSelection])

  // Link to a canvas (?note=…)
  useEffect(() => {
    if (!loaded) return
    const id = new URLSearchParams(location.search).get('note')
    if (!id) return
    getNote(id)
      .then((n) => {
        if (n) {
          setScreen('notes')
          history.replaceState({ note: n.id }, '', `?note=${n.id}`)
          setOpenNote(n)
        } else {
          history.replaceState(null, '', location.pathname)
          toast('That canvas isn’t shared with you, or it was deleted')
        }
      })
      .catch(() => toast('Couldn’t open that canvas'))
  }, [loaded])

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


  const formProps = {
    knownTags,
    onClose: closeModal,
  }

  /** Tasks just dropped into Done: confetti and a cheer, straight away. */
  const celebrateDone = (taskIds: string[]) => {
    if (!taskIds.length) return
    const n = taskIds.length
    const detail = n > 1 ? `${n} tasks are done` : `“${locate(board, taskIds[0])?.task.title ?? 'Task'}” is done`
    fireConfetti()
    setCheer({ id: Date.now(), text: randomCheer(), detail })
  }
  const clearCheer = useCallback(() => setCheer(null), [])

  // ----- Tutorials (see lib/tours.ts) -----
  const [tour, setTour] = useState<TourDef | null>(null)
  const seenRef = useRef(new Set(toursSeen))
  const tourPlace: TourPlace | null = modal?.kind === 'settings' ? 'settings' : modal || ownerOpen ? null : 'board'
  useEffect(() => {
    // Plays by itself the first time someone reaches a screen, once nothing else is going on.
    if (tour || introPlaying || !loaded || !tourPlace || draggingId) return
    const due = dueTour(tourPlace, seenRef.current)
    if (!due) return
    const t = setTimeout(() => setTour(due), tourPlace === 'settings' ? 550 : 700)
    return () => clearTimeout(t)
  }, [tour, introPlaying, loaded, tourPlace, draggingId])
  const finishTour = useCallback((_completed: boolean, visited: string[]) => {
    setTour(null)
    const seen = seenRef.current
    const fresh = coveredBy(visited).filter((id) => !seen.has(id))
    if (!fresh.length) return
    fresh.forEach((id) => seen.add(id))
    void supabase.auth.updateUser({ data: { tours_seen: [...seen] } })
  }, [])
  const tourSteps = useMemo(
    () =>
      tour
        ?.steps({ name: account.me.name, isAdmin: account.isAdmin, isOwner: account.isOwner })
        .map((s) => ({ ...s, place: s.place ?? tour.place })) ?? [],
    [tour, account.me.name, account.isAdmin, account.isOwner],
  )
  // The tutorial opens and closes Settings as it goes.
  const showPlace = useCallback((place: string) => setModal(place === 'settings' ? { kind: 'settings' } : null), [])
  const replayTour = useCallback(() => {
    setModal(null)
    setTimeout(() => setTour(fullTour('board')), 350)
  }, [])

  // ----- Keyboard shortcuts (listed in Settings) -----
  const shortcutRef = useRef<(e: KeyboardEvent) => void>(() => {})
  shortcutRef.current = (e) => {
    if (modal || tour || draggingId || ownerOpen || openNote || ignoreShortcut(e)) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    if (k === 'n') newTask()
    else if (k === 't') goToday(screen === 'schedule' && viewMode === 'day' ? 'week' : viewMode)
    else if (k === 'b') setScreen('board')
    else if (k === 's') setScreen('schedule')
    else if (k === 'e') setScreen('notes')
    else if (k === 'd' || k === 'w' || k === 'm') {
      if (k === 'd' && screen === 'schedule') return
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
            screen={screen}
            onScreen={setScreen}
          />
          {screen === 'notes' ? (
            <NotesHome me={account.me} member={account.member} onOpen={showNote} createSignal={newCanvas} refreshSignal={notesChanged} />
          ) : screen === 'board' ? (
            <Board
              board={board}
              visible={visible}
              setBoard={setBoard}
              onDraggingChange={setDraggingId}
              onMovedToDone={celebrateDone}
              scrollToColumnRef={scrollToColumnRef}
            />
          ) : (
            <Schedule
              board={personBoard}
              range={range}
              mode={viewMode}
              isPhone={isPhone}
              direction={direction}
              canEdit={account.canEditTask}
              member={account.member}
              onOpen={openTask}
              onReschedule={reschedule}
              onNew={(startOn) => setModal({ kind: 'create', id: crypto.randomUUID(), scheduleFrom: startOn })}
            />
          )}
        </div>

        <motion.button
          type="button"
          aria-label={screen === 'notes' ? 'New canvas' : 'New task'}
          data-tour="new"
          onClick={newTask}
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
              taskId={modal.id}
              scheduleFrom={modal.scheduleFrom}
              onSubmit={(draft, column) => createTask(modal.id, draft, column)}
              onCancel={closeModal}
            />
          )}
          {modal?.kind === 'settings' && (
            <SettingsPanel
              onClose={closeModal}
              appearance={appearance}
              onAppearance={onAppearance}
              onReplayTour={replayTour}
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
        <AnimatePresence>
          {openNote && <NoteCanvas key={openNote.id} note={openNote} me={account.me} member={account.member} onClose={closeNote} />}
        </AnimatePresence>
        <SelectionBar count={selected.size} disabled={selectedColumns} onMove={moveSelected} onClear={clearSelection} />
        <Cheer cheer={cheer} onDone={clearCheer} />
        <AnimatePresence>
          {tour && <Tour key={tour.id} steps={tourSteps} onPlace={showPlace} onFinish={finishTour} />}
        </AnimatePresence>
      </BoardContext.Provider>
  )
}
