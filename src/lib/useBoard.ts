import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react'
import type { Board, ColumnId } from '../types'
import { COLUMNS, emptyBoard } from '../types'
import { supabase } from './supabase'
import { boardFromRows, boardRows, fetchTasks, fromRow, reposition, rowKey, writeChanges, type TaskRow } from './db'
import { toast } from '../components/Toaster'

type Remote = { type: 'upsert'; row: TaskRow } | { type: 'delete'; id: string }

/** Insert/replace a task from the server, keeping the column ordered by position. */
function applyRemote(board: Board, change: Remote): Board {
  const id = change.type === 'delete' ? change.id : change.row.id
  const next = {} as Board
  for (const c of COLUMNS) next[c.id] = board[c.id].filter((t) => t.id !== id)
  if (change.type === 'upsert') {
    const { task, status, position } = fromRow(change.row)
    const col = next[status as ColumnId]
    if (!col) return next
    const at = col.findIndex((t) => (t.position ?? 0) > position)
    col.splice(at === -1 ? col.length : at, 0, task)
  }
  return next
}

/**
 * The board, synced with Supabase:
 * - loads all tasks, then listens for teammates' changes in real time
 * - saves only what changed, and not while a card is mid-drag (`paused`)
 */
export function useBoard(paused: boolean) {
  const [board, setBoardState] = useState<Board>(emptyBoard)
  const [loaded, setLoaded] = useState(false)
  /** What the server has, by task id → fingerprint */
  const saved = useRef(new Map<string, string>())
  const pending = useRef<Remote[]>([])
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  const load = useCallback(async () => {
    try {
      const rows = await fetchTasks()
      const b = boardFromRows(rows)
      saved.current = new Map(rows.map((r) => [r.id, rowKey(r)]))
      setBoardState(b)
      setLoaded(true)
    } catch {
      toast('Couldn’t load tasks. Check your connection.')
    }
  }, [])

  useEffect(() => {
    load()
    const channel = supabase
      .channel('tasks-board')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, (payload) => {
        const change: Remote =
          payload.eventType === 'DELETE'
            ? { type: 'delete', id: (payload.old as { id: string }).id }
            : { type: 'upsert', row: payload.new as TaskRow }
        // Skip echoes of our own saves.
        if (change.type === 'upsert' && saved.current.get(change.row.id) === rowKey(change.row)) return
        if (change.type === 'delete' && !saved.current.has(change.id)) return
        if (pausedRef.current) {
          pending.current.push(change)
          return
        }
        if (change.type === 'delete') saved.current.delete(change.id)
        else saved.current.set(change.row.id, rowKey(change.row))
        setBoardState((b) => applyRemote(b, change))
      })
      .subscribe((status) => {
        // Catch up on anything missed while disconnected.
        if (status === 'SUBSCRIBED') load()
      })
    return () => {
      supabase.removeChannel(channel)
    }
  }, [load])

  // Apply teammates' changes that arrived mid-drag, once the card is dropped.
  useEffect(() => {
    if (paused || !pending.current.length) return
    const changes = pending.current
    pending.current = []
    for (const c of changes) {
      if (c.type === 'delete') saved.current.delete(c.id)
      else saved.current.set(c.row.id, rowKey(c.row))
    }
    setBoardState((b) => changes.reduce(applyRemote, b))
  }, [paused])

  // Save local changes.
  useEffect(() => {
    if (!loaded || paused) return
    const rows = boardRows(board)
    const changed = [...rows.values()].filter((r) => saved.current.get(r.id) !== rowKey(r))
    // Tasks the server already has are updated; the rest are new.
    const inserts = changed.filter((r) => !saved.current.has(r.id))
    const updates = changed.filter((r) => saved.current.has(r.id))
    const deletes = [...saved.current.keys()].filter((id) => !rows.has(id))
    if (!changed.length && !deletes.length) return
    for (const r of changed) saved.current.set(r.id, rowKey(r))
    for (const id of deletes) saved.current.delete(id)
    writeChanges(inserts, updates, deletes).catch(() => {
      toast('Couldn’t save your change. Reloading the board…')
      load()
    })
  }, [board, loaded, paused, load])

  // Re-sync when the tab comes back (e.g. a task was reassigned away from you,
  // which realtime can't tell you about once you're no longer allowed to see it).
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && !pausedRef.current && load()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  const setBoard = useCallback(
    (update: SetStateAction<Board>) =>
      setBoardState((prev) => reposition(typeof update === 'function' ? update(prev) : update)),
    [],
  )

  return { board, setBoard, loaded }
}
