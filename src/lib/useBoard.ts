import { useEffect, useState } from 'react'
import type { Board } from '../types'
import { COLUMNS } from '../types'
import { sampleBoard } from './sampleData'

// Temporary local persistence until Supabase is wired up (step 3).
const STORAGE_KEY = 'tasks.board.v1'

function load(): Board {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Board
      if (COLUMNS.every((c) => Array.isArray(parsed[c.id]))) return parsed
    }
  } catch {
    /* storage unavailable or corrupt — fall back to sample data */
  }
  return sampleBoard
}

export function useBoard() {
  const [board, setBoard] = useState<Board>(load)
  return [board, setBoard] as const
}

/** Persist only when not mid-drag, so intermediate hover states aren't saved. */
export function usePersistBoard(board: Board, paused: boolean) {
  useEffect(() => {
    if (paused) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(board))
    } catch {
      /* ignore */
    }
  }, [board, paused])
}

export function resetBoard() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
}
