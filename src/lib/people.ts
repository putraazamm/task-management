import type { Board } from '../types'
import { COLUMNS } from '../types'

/** Whose board is on screen: everyone's, mine, or a teammate's (their member id). */
export type BoardView = 'all' | 'me' | string

export function filterByPerson(board: Board, view: BoardView, meId: string): Board {
  if (view === 'all') return board
  const who = view === 'me' ? meId : view
  const out = {} as Board
  for (const c of COLUMNS) out[c.id] = board[c.id].filter((t) => t.assigneeId === who)
  return out
}

/** Only the tasks on one department's board. */
export function filterByDepartment(board: Board, departmentId: string): Board {
  const out = {} as Board
  for (const c of COLUMNS) out[c.id] = board[c.id].filter((t) => t.departmentId === departmentId)
  return out
}
