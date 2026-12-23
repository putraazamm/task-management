export const COLUMNS = [
  { id: 'backlog', title: 'Backlog' },
  { id: 'todo', title: 'To Do' },
  { id: 'in_progress', title: 'In Progress' },
  { id: 'review', title: 'Review' },
  { id: 'done', title: 'Done' },
] as const

export type ColumnId = (typeof COLUMNS)[number]['id']

export type Priority = 'low' | 'medium' | 'high'

export type TagColor = 'yellow' | 'cyan' | 'pink' | 'green' | 'purple' | 'orange'

export interface Tag {
  label: string
  color: TagColor
}

export interface Attachment {
  id: string
  /** File name, or the title of a link */
  name: string
  size: number
  type: string
  /** Present for link attachments (no file in storage) */
  url?: string
}

export interface Task {
  id: string
  title: string
  description?: string
  /** Member ids ('' when the member was removed) */
  assigneeId: string
  assignerId: string
  /** ISO date-time string */
  dueAt?: string
  priority: Priority
  tags: Tag[]
  /** Parent task when this is a subtask */
  parentId?: string
  attachments?: Attachment[]
  createdAt?: string
  /** Set when the task enters Done, cleared when it leaves */
  completedAt?: string
  /** Order within its column (fractional; only moved cards get a new value) */
  position?: number
  /** The department board this task belongs to */
  departmentId: string
  /** On the schedule (Gantt) from this day… (YYYY-MM-DD, local) */
  startOn?: string
  /** …to this day, inclusive. Both set, or neither. */
  endOn?: string
}

export const emptyBoard = (): Board => ({ backlog: [], todo: [], in_progress: [], review: [], done: [] })

export type ViewMode = 'day' | 'week' | 'month'

export type Role = 'admin' | 'member'

export interface Member {
  id: string
  name: string
  email?: string
  role: Role
  /** Home department (teammates see this department's board) */
  departmentId?: string
  /** Small JPEG data URL (256×256) */
  avatar?: string
}

export interface Company {
  id: string
  name: string
}

export interface Department {
  id: string
  name: string
}

export type Board = Record<ColumnId, Task[]>

export const isColumnId = (id: unknown): id is ColumnId =>
  COLUMNS.some((c) => c.id === id)
