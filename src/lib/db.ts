import type { Attachment, Board, ColumnId, Priority, Tag, Task } from '../types'
import { COLUMNS, emptyBoard } from '../types'
import { supabase } from './supabase'

/** Shape of a row in public.tasks */
export interface TaskRow {
  id: string
  title: string
  description: string | null
  status: ColumnId
  position: number
  assignee_id: string | null
  assigner_id: string | null
  due_at: string | null
  priority: Priority
  tags: Tag[]
  parent_id: string | null
  attachments: Attachment[]
  created_at?: string
  completed_at: string | null
}

export function toRow(task: Task, status: ColumnId, position: number): TaskRow {
  return {
    id: task.id,
    title: task.title,
    description: task.description ?? null,
    status,
    position,
    assignee_id: task.assigneeId || null,
    assigner_id: task.assignerId || null,
    due_at: task.dueAt ?? null,
    priority: task.priority,
    tags: task.tags,
    parent_id: task.parentId ?? null,
    attachments: task.attachments ?? [],
    completed_at: task.completedAt ?? null,
  }
}

export function fromRow(r: TaskRow): { task: Task; status: ColumnId; position: number } {
  return {
    status: r.status,
    position: r.position,
    task: {
      id: r.id,
      title: r.title,
      description: r.description ?? undefined,
      assigneeId: r.assignee_id ?? '',
      assignerId: r.assigner_id ?? '',
      dueAt: r.due_at ?? undefined,
      priority: r.priority,
      tags: r.tags ?? [],
      parentId: r.parent_id ?? undefined,
      attachments: r.attachments ?? [],
      createdAt: r.created_at,
      completedAt: r.completed_at ?? undefined,
    },
  }
}

const time = (iso: string | null) => (iso ? new Date(iso).getTime() : null)

/**
 * Comparable fingerprint of a row. Ignores server timestamps, normalises date
 * formats (+00:00 vs Z) and JSON key order (Postgres jsonb reorders keys).
 */
export function rowKey(r: TaskRow) {
  return JSON.stringify([
    r.title,
    r.description,
    r.status,
    r.position,
    r.assignee_id,
    r.assigner_id,
    time(r.due_at),
    r.priority,
    (r.tags ?? []).map((t) => [t.label, t.color]),
    r.parent_id,
    (r.attachments ?? []).map((a) => [a.id, a.name, a.size, a.type]),
    time(r.completed_at),
  ])
}

/** Every task as a row, with position = its index in the column. */
export function boardRows(board: Board): Map<string, TaskRow> {
  const rows = new Map<string, TaskRow>()
  for (const c of COLUMNS) board[c.id].forEach((t, i) => rows.set(t.id, toRow(t, c.id, i)))
  return rows
}

export function boardFromRows(rows: TaskRow[]): Board {
  const board = emptyBoard()
  const sorted = [...rows].sort((a, b) => a.position - b.position)
  for (const r of sorted) {
    const { task, status } = fromRow(r)
    if (board[status]) board[status].push(task)
  }
  return board
}

export async function fetchTasks(): Promise<TaskRow[]> {
  const { data, error } = await supabase.from('tasks').select('*').order('position')
  if (error) throw error
  return data as TaskRow[]
}

export async function writeChanges(upserts: TaskRow[], deletes: string[]) {
  // Upserts first so subtasks are detached before a parent is deleted.
  if (upserts.length) {
    const { error } = await supabase.from('tasks').upsert(upserts)
    if (error) throw error
  }
  if (deletes.length) {
    const { error } = await supabase.from('tasks').delete().in('id', deletes)
    if (error) throw error
  }
}
