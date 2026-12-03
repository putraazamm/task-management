import type { Board, ColumnId, Task } from '../types'
import { COLUMNS } from '../types'

export function locate(board: Board, id: string): { task: Task; column: ColumnId } | undefined {
  for (const c of COLUMNS) {
    const task = board[c.id].find((t) => t.id === id)
    if (task) return { task, column: c.id }
  }
}

export const allTasks = (board: Board) => COLUMNS.flatMap((c) => board[c.id])

/** Stamp/clear completedAt when a task enters/leaves Done. */
export function withCompletion(task: Task, from: ColumnId | undefined, to: ColumnId): Task {
  if (to === 'done' && from !== 'done') return { ...task, completedAt: new Date().toISOString() }
  if (to !== 'done' && task.completedAt) return { ...task, completedAt: undefined }
  return task
}

/** Insert or update a task, moving it to `column` (appended) if its column changed. */
export function upsertTask(board: Board, task: Task, column: ColumnId): Board {
  const found = locate(board, task.id)
  const next = withCompletion(task, found?.column, column)
  if (found && found.column === column) {
    return { ...board, [column]: board[column].map((t) => (t.id === task.id ? next : t)) }
  }
  const out = { ...board, [column]: [...board[column], next] }
  if (found) out[found.column] = board[found.column].filter((t) => t.id !== task.id)
  return out
}

/** Remove a task; its subtasks become top-level tasks. */
export function removeTask(board: Board, id: string): Board {
  const out = {} as Board
  for (const c of COLUMNS) {
    out[c.id] = board[c.id]
      .filter((t) => t.id !== id)
      .map((t) => (t.parentId === id ? { ...t, parentId: undefined } : t))
  }
  return out
}

export function subtaskStats(board: Board) {
  const stats = new Map<string, { done: number; total: number }>()
  for (const c of COLUMNS) {
    for (const t of board[c.id]) {
      if (!t.parentId) continue
      const s = stats.get(t.parentId) ?? { done: 0, total: 0 }
      s.total++
      if (c.id === 'done') s.done++
      stats.set(t.parentId, s)
    }
  }
  return stats
}
