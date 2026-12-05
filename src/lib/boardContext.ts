import { createContext, useContext } from 'react'
import type { Range } from './range'
import type { Task } from '../types'

export interface BoardCtx {
  openTask: (id: string) => void
  range: Range
  subtasks: Map<string, { done: number; total: number }>
  /** May the signed-in person drag this card? */
  canMove: (task: Task) => boolean
  /** Cards picked with the tick box or Shift/⌘/Ctrl + click */
  selected: ReadonlySet<string>
  toggleSelect: (id: string) => void
  clearSelection: () => void
}

export const BoardContext = createContext<BoardCtx | null>(null)

export function useBoardCtx() {
  const ctx = useContext(BoardContext)
  if (!ctx) throw new Error('BoardContext missing')
  return ctx
}

// Clicks that land right after a drag ends shouldn't open the card.
let lastDragEnd = 0
export const markDragEnd = () => {
  lastDragEnd = Date.now()
}
export const justDragged = () => Date.now() - lastDragEnd < 250
