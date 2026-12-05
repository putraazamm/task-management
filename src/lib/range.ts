import type { Board, ColumnId, Task, ViewMode } from '../types'
import { COLUMNS } from '../types'

export interface Range {
  /** inclusive */
  start: Date
  /** exclusive */
  end: Date
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

export function getRange(mode: ViewMode, anchor: Date): Range {
  const d = startOfDay(anchor)
  if (mode === 'day') {
    return { start: d, end: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) }
  }
  if (mode === 'week') {
    // Monday-start week
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))
    return { start, end: new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7) }
  }
  return {
    start: new Date(d.getFullYear(), d.getMonth(), 1),
    end: new Date(d.getFullYear(), d.getMonth() + 1, 1),
  }
}

export function shiftAnchor(mode: ViewMode, anchor: Date, dir: number) {
  const d = startOfDay(anchor)
  if (mode === 'day') d.setDate(d.getDate() + dir)
  else if (mode === 'week') d.setDate(d.getDate() + dir * 7)
  else return new Date(d.getFullYear(), d.getMonth() + dir, 1)
  return d
}

export function rangeLabel(mode: ViewMode, { start, end }: Range, compact: boolean) {
  const last = new Date(end.getTime() - 1)
  if (mode === 'day') {
    return compact
      ? `${DAYS[start.getDay()]} ${start.getDate()} ${MONTHS[start.getMonth()]}`
      : `${DAYS[start.getDay()]}, ${start.getDate()}/${start.getMonth() + 1}/${start.getFullYear()}`
  }
  if (mode === 'week') {
    return compact
      ? `${start.getDate()} ${MONTHS[start.getMonth()]} – ${last.getDate()} ${MONTHS[last.getMonth()]}`
      : `${start.getDate()}/${start.getMonth() + 1}/${start.getFullYear()} - ${last.getDate()}/${last.getMonth() + 1}/${last.getFullYear()}`
  }
  return compact
    ? `${MONTHS[start.getMonth()]} ${start.getFullYear()}`
    : start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
}

const within = (iso: string | undefined, r: Range) => {
  if (!iso) return false
  const t = new Date(iso).getTime()
  return t >= r.start.getTime() && t < r.end.getTime()
}

/**
 * Is `task` (sitting in `column`) shown for range `r`?
 * - No due date: always shown.
 * - Unfinished (Backlog/To Do/In Progress/Review): shown from its due period
 *   onwards — anything not finished carries over into the next day/week/month.
 * - Done: shown in the period it was due or completed.
 */
export function isVisible(task: Task, column: ColumnId, r: Range) {
  if (column === 'done') {
    if (!task.dueAt && !task.completedAt) return true
    return within(task.dueAt, r) || within(task.completedAt, r)
  }
  if (!task.dueAt) return true
  return new Date(task.dueAt).getTime() < r.end.getTime()
}

/** Unfinished task due before this range started — it was carried over. */
export function isCarriedOver(task: Task, column: ColumnId, r: Range) {
  return column !== 'done' && !!task.dueAt && new Date(task.dueAt).getTime() < r.start.getTime()
}

/** `alwaysShow`: cards kept on screen whatever their dates (being dragged, waiting for confirmation). */
export function filterBoard(board: Board, r: Range, alwaysShow?: ReadonlySet<string>): Board {
  const out = {} as Board
  for (const c of COLUMNS) {
    out[c.id] = board[c.id].filter((t) => alwaysShow?.has(t.id) || isVisible(t, c.id, r))
  }
  return out
}
