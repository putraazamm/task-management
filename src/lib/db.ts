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
  department_id: string
  assignee_id: string | null
  assigner_id: string | null
  due_at: string | null
  priority: Priority
  tags: Tag[]
  parent_id: string | null
  attachments: Attachment[]
  created_at?: string
  completed_at: string | null
  /** Schedule (Gantt) days, YYYY-MM-DD */
  start_on: string | null
  end_on: string | null
}

export function toRow(task: Task, status: ColumnId): TaskRow {
  return {
    id: task.id,
    title: task.title,
    description: task.description ?? null,
    status,
    position: task.position ?? 0,
    department_id: task.departmentId,
    assignee_id: task.assigneeId || null,
    assigner_id: task.assignerId || null,
    due_at: task.dueAt ?? null,
    priority: task.priority,
    tags: task.tags,
    parent_id: task.parentId ?? null,
    attachments: task.attachments ?? [],
    completed_at: task.completedAt ?? null,
    start_on: task.startOn && task.endOn ? task.startOn : null,
    end_on: task.startOn && task.endOn ? task.endOn : null,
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
      position: r.position,
      departmentId: r.department_id,
      startOn: r.start_on ?? undefined,
      endOn: r.end_on ?? undefined,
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
    r.department_id,
    r.assignee_id,
    r.assigner_id,
    time(r.due_at),
    r.priority,
    (r.tags ?? []).map((t) => [t.label, t.color]),
    r.parent_id,
    (r.attachments ?? []).map((a) => [a.id, a.name, a.size, a.type, a.url ?? null]),
    time(r.completed_at),
    r.start_on ?? null,
    r.end_on ?? null,
  ])
}

/** Every task as a row. */
export function boardRows(board: Board): Map<string, TaskRow> {
  const rows = new Map<string, TaskRow>()
  for (const c of COLUMNS) for (const t of board[c.id]) rows.set(t.id, toRow(t, c.id))
  return rows
}

/** Indices of the longest strictly increasing run of known positions (kept as-is). */
function keptIndices(col: Task[]): Set<number> {
  const idx: number[] = [] // indices with a known position
  col.forEach((t, i) => t.position !== undefined && idx.push(i))
  const len = idx.map(() => 1)
  const prevOf = idx.map(() => -1)
  for (let a = 0; a < idx.length; a++) {
    for (let b = 0; b < a; b++) {
      if (col[idx[b]].position! < col[idx[a]].position! && len[b] + 1 > len[a]) {
        len[a] = len[b] + 1
        prevOf[a] = b
      }
    }
  }
  const keep = new Set<number>()
  let k = len.length ? len.indexOf(Math.max(...len)) : -1
  while (k !== -1) {
    keep.add(idx[k])
    k = prevOf[k]
  }
  return keep
}

/**
 * Give out-of-order cards a position between their neighbours, leaving every
 * other card untouched (usually only the card you just moved changes).
 * People see different subsets of the board, so renumbering whole columns
 * would make clients overwrite each other.
 */
export function reposition(board: Board): Board {
  let out: Board | null = null
  for (const c of COLUMNS) {
    const col = board[c.id]
    const keep = keptIndices(col)
    if (keep.size === col.length) continue
    const copy = [...col]
    let i = 0
    while (i < col.length) {
      if (keep.has(i)) {
        i++
        continue
      }
      // A run of cards that need new positions: [i, j)
      let j = i
      while (j < col.length && !keep.has(j)) j++
      const before = i > 0 ? copy[i - 1].position! : undefined
      const after = j < col.length ? copy[j].position! : undefined
      const n = j - i
      for (let m = 1; m <= n; m++) {
        const pos =
          before !== undefined && after !== undefined
            ? before + ((after - before) * m) / (n + 1)
            : before !== undefined
              ? before + m
              : after !== undefined
                ? after - (n + 1 - m)
                : m - 1
        copy[i + m - 1] = { ...col[i + m - 1], position: pos }
      }
      i = j
    }
    out ??= { ...board }
    out[c.id] = copy
  }
  return out ?? board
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

/**
 * Save changes as plain INSERTs (new tasks) and UPDATEs (existing tasks).
 * Not an upsert: Postgres checks an upsert against the *insert* rules too, and
 * teammates may move a task an admin gave them but may not create one like it.
 */
export async function writeChanges(inserts: TaskRow[], updates: TaskRow[], deletes: string[]) {
  if (inserts.length) {
    const { error } = await supabase.from('tasks').insert(inserts)
    if (error) throw error
  }
  // Updates before deletes, so subtasks are detached before a parent is deleted.
  await Promise.all(
    updates.map(async ({ id, ...changes }) => {
      const { data, error } = await supabase.from('tasks').update(changes).eq('id', id).select('id')
      if (error) throw error
      if (!data?.length) throw new Error('Not allowed to change this task')
    }),
  )
  if (deletes.length) {
    const { error } = await supabase.from('tasks').delete().in('id', deletes)
    if (error) throw error
  }
}
