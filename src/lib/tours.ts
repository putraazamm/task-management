import type { TourStep } from '../components/Tour'

/**
 * Every tutorial in Taskie. The main tutorial walks the board, then opens Settings and walks that
 * too. Each screen's part plays by itself once per person, the first time they reach it, and is
 * remembered on the account (`user_metadata.tours_seen`). Settings → Help replays the whole thing.
 * A step's `place` says which screen it's on; the tutorial opens or closes Settings to get there.
 *
 * Shipping a new feature? Give it a tutorial:
 *  1. Mark what to point at with a `data-tour="…"` attribute.
 *  2. Add a step for it to the full tour of that screen, so newcomers learn it in place.
 *  3. If people who already took that tour should hear about it too, add a short tour below with
 *     `partOf` set to the screen's tour id. It plays once for existing people; newcomers who take
 *     the full tour never see it twice (finishing the full tour also marks its parts as seen).
 */
export type TourPlace = 'board' | 'settings'

export interface TourContext {
  name: string
  isAdmin: boolean
  isOwner: boolean
}

export interface TourDef {
  id: string
  place: TourPlace
  /** A "what's new" tour whose steps also live in this full tour */
  partOf?: string
  steps: (c: TourContext) => TourStep[]
}

const ACCOUNTS_STEP: TourStep = {
  id: 's-accounts',
  target: ['[data-tour="s-accounts"]'],
  title: 'Switch accounts',
  body: 'Have a personal and a work account? Add both here, label them, and switch with one tap. No password each time.',
}

const SCHEDULE_STEP: TourStep = {
  id: 'screen',
  target: ['[data-tour="screen"]'],
  title: 'Board, Schedule, Notes',
  body: 'Schedule shows tasks on a timeline: drag a bar to move it. Notes is a free canvas for ideas, sketches and tables, private or shared with your department.',
}

const BOARD: TourDef = {
  id: 'board',
  place: 'board',
  steps: (c) => [
    { id: 'hello', title: 'Quick tour', body: `Hi ${c.name}! Let me show you around Taskie. It takes about a minute.` },
    { id: 'department', target: ['[data-tour="department"]'], title: 'Departments', body: 'Switch between your company’s departments. Each one has its own board.' },
    SCHEDULE_STEP,
    { id: 'people', target: ['[data-tour="people"]'], title: 'Whose board', body: 'See everyone’s tasks, just yours, or one teammate’s. Other people’s boards are view-only.' },
    { id: 'timeframe', target: ['[data-tour="timeframe"]'], title: 'Day, Week, Month', body: 'How much time the board shows. Unfinished tasks carry over into the next day, week or month.' },
    { id: 'date', target: ['[data-tour="date"]'], title: 'Pick a date', body: 'Tap the date to choose from a calendar. The arrows on each side step back and forward.' },
    { id: 'today', target: ['[data-tour="today"]'], title: 'Today', body: 'Lost in time? Jump back to today, this week or this month.' },
    { id: 'sort', target: ['[data-tour="sort"]'], title: 'Sort', body: 'Line up every column by priority or by due date.' },
    { id: 'columns', target: ['[data-tour="column-tabs"]', '[data-column="todo"] > header'], title: 'Columns', body: 'Tasks travel left to right: Backlog → To Do → In Progress → Review → Done.' },
    { id: 'card', target: ['[data-task-id]'], title: 'Tasks', body: 'Drag a card to another column (on a phone, press and hold first). Tap it to see all its details.' },
    { id: 'select', target: ['[data-task-id] [role="checkbox"]'], title: 'Move several at once', body: 'Tick this circle, or Shift + click cards, to select a few and move them together.' },
    { id: 'done', target: ['[data-tab="done"]', '[data-column="done"] > header'], title: 'Done!', body: 'Finished a task? Drop it in Done and we’ll celebrate with you.' },
    { id: 'new', target: ['[data-tour="new"]'], title: 'New task', body: 'Create a task here, or just press N on your keyboard.' },
    {
      id: 'settings',
      target: ['[data-tour="settings"]'],
      title: 'You & Settings',
      body: c.isAdmin
        ? 'Your photo opens Settings: your profile, the look of Taskie, and your team. Let’s look inside.'
        : 'Your photo opens Settings: your profile, password and the look of Taskie. Let’s look inside.',
    },
    // …then straight on into Settings (its intro card is skipped, we just introduced it)
    ...SETTINGS.steps(c).filter((s) => s.id !== 's-hello'),
    { id: 'bye', place: 'settings', title: 'You’re all set!', body: 'Replay this tutorial any time from Settings → Help.' },
  ],
}

const SETTINGS: TourDef = {
  id: 'settings',
  place: 'settings',
  steps: ({ isAdmin, isOwner }) => {
    const steps: (TourStep | false)[] = [
      {
        id: 's-hello',
        title: 'Your Settings',
        body: isAdmin
          ? 'Everything about you, your company and your team lives here. Here’s a quick look.'
          : 'Everything about you and how Taskie looks lives here. Here’s a quick look.',
      },
      { id: 's-photo', target: ['[data-tour="s-photo"]'], title: 'Your photo', body: 'Tap the camera to add a photo. Teammates see it on the tasks you give and get.' },
      ACCOUNTS_STEP,
      { id: 's-profile', target: ['[data-tour="s-profile"]'], title: 'Your name', body: 'How you appear on the board and on everyone’s tasks.' },
      isAdmin
        ? { id: 's-org', target: ['[data-tour="s-org"]'], title: 'Company', body: 'Rename your company. Everyone in it sees the new name.' }
        : { id: 's-org', target: ['[data-tour="s-org"]'], title: 'Company & department', body: 'Set by your admin. Ask them if you’re in the wrong department.' },
      isAdmin && {
        id: 's-departments',
        target: ['[data-tour="s-departments"]'],
        title: 'Departments',
        body: 'Add one for each team, like Marketing or Sales. Each gets its own board. Rename or delete them here too.',
      },
      { id: 's-appearance', target: ['[data-tour="s-appearance"]'], title: 'Look & feel', body: 'Light, dark or match your device, plus a background for the board. Press Save and it stays, even after you sign out.' },
      { id: 's-shortcuts', target: ['[data-tour="s-shortcuts"]'], title: 'Shortcuts', body: 'Keyboard shortcuts to get around faster, like N for a new task and T for today.' },
      { id: 's-help', target: ['[data-tour="s-help"]'], title: 'Help', body: 'Missed something? “Show the tutorial again” replays this whole tour.' },
      { id: 's-password', target: ['[data-tour="s-password"]'], title: 'Password', body: 'Change your password. If you got a temporary one from your admin, change it here first.' },
      isAdmin && {
        id: 's-team',
        target: ['[data-tour="s-team"]'],
        title: 'Your team',
        body: 'Everyone in your company. Make someone an admin, move them to another department, reset a forgotten password, or remove them.',
      },
      isAdmin && {
        id: 's-add',
        target: ['[data-tour="s-add"]'],
        title: 'Add a teammate',
        body: 'Type their name and email, then tap Add teammate. You’ll get a temporary password to send them privately.',
      },
      isOwner && { id: 's-owner', target: ['[data-tour="s-owner"]'], title: 'Owner dashboard', body: 'Only you see this. Manage companies and their admins.' },
      {
        id: 's-save',
        target: ['[data-tour="s-save"]'],
        title: 'Save',
        body: isAdmin
          ? 'Name, photo, company and look stick once you press Save. Team, department and password changes happen straight away.'
          : 'Name, photo and look stick once you press Save. Password changes happen straight away.',
      },
    ]
    return steps.filter((s): s is TourStep => !!s).map((s) => ({ ...s, place: 'settings' }))
  },
}

// ---------- What's new ----------

/** Dec 2026: several accounts on one device */
const ACCOUNTS: TourDef = {
  id: 'accounts',
  place: 'settings',
  partOf: 'settings',
  steps: () => [{ ...ACCOUNTS_STEP, title: 'New: more than one account' }],
}

/** Dec 2026: the schedule (Gantt) view */
const SCHEDULE: TourDef = {
  id: 'schedule',
  place: 'board',
  partOf: 'board',
  steps: () => [
    {
      ...SCHEDULE_STEP,
      title: 'New: the schedule',
      body: 'Switch to Schedule to see tasks on a timeline. Drag a bar to move it, or drag its ends to change the dates. Turn on “Show on schedule” in a task to add it.',
    },
  ],
}

/** Dec 2026: Notes canvases */
const NOTES: TourDef = {
  id: 'notes',
  place: 'board',
  partOf: 'board',
  steps: () => [
    {
      ...SCHEDULE_STEP,
      id: 'notes-new',
      title: 'New: Notes',
      body: 'Tap Notes for canvases like Arc’s Easel: write anywhere, add sticky notes, photos, drawings, shapes, arrows and tables. Share one with your department to work on it together.',
    },
  ],
}

/** Short "what's new" tours go here, each with `partOf`. */
export const TOURS: TourDef[] = [BOARD, SETTINGS, ACCOUNTS, SCHEDULE, NOTES]

export const fullTour = (place: TourPlace) => TOURS.find((t) => t.place === place && !t.partOf)!

/** Tours already taken, from the account. Accounts from before `tours_seen` only had `tour_done`. */
export function seenTours(meta: Record<string, unknown> | undefined): Set<string> {
  const seen = new Set<string>(Array.isArray(meta?.tours_seen) ? meta.tours_seen.filter((v): v is string => typeof v === 'string') : [])
  if (meta?.tour_done === true) seen.add('board')
  return seen
}

/** The tour that should play by itself on this screen, if any. */
export function dueTour(place: TourPlace, seen: ReadonlySet<string>): TourDef | null {
  const full = fullTour(place)
  if (!seen.has(full.id)) return full
  return TOURS.find((t) => t.place === place && t.partOf && !seen.has(t.id)) ?? null
}

/**
 * Ids marked as seen once a tour ends, from the screens it actually reached: skip the main
 * tutorial on the board and the Settings part still plays the first time Settings opens.
 * A full tour also covers its "what's new" parts.
 */
export function coveredBy(visited: Iterable<string>): string[] {
  const ids: string[] = []
  for (const place of visited) {
    const full = TOURS.find((t) => t.place === place && !t.partOf)
    if (full) ids.push(full.id, ...TOURS.filter((t) => t.partOf === full.id).map((t) => t.id))
  }
  return ids
}
