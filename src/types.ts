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

export interface Task {
  id: string
  title: string
  description?: string
  assignee: string
  assigner: string
  /** ISO date-time string */
  dueAt?: string
  priority: Priority
  tags: Tag[]
}

export type Board = Record<ColumnId, Task[]>

export const isColumnId = (id: unknown): id is ColumnId =>
  COLUMNS.some((c) => c.id === id)
