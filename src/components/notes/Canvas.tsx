import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, animate, motion } from 'motion/react'
import clsx from 'clsx'
import {
  fetchItems,
  saveItems,
  subscribeNote,
  toItem,
  updateNote,
  uploadImage,
  type ColorTarget,
  type InkColor,
  type ItemKind,
  type Note,
  type NoteItem,
  type ShapeKind,
  type Sharing,
  type StickyColor,
  type TextSize,
} from '../../lib/notes'
import type { Member } from '../../types'
import { Avatar } from '../Avatar'
import { copyText, toast } from '../Toaster'
import { listStyleOf, setListStyle, type ListStyle } from '../../lib/lists'
import { FONT_STACK, allHave, remapMarks, toggleAll, type Flag, type FontKind } from '../../lib/rich'
import { INK, INK_ORDER, ItemView, STICKY, STICKY_ORDER, boxOf, rangeKeys, strokePath, type CellRange } from './items'

// ---------- types & helpers ----------

export type Tool = 'select' | 'hand' | 'text' | 'sticky' | 'pen' | 'shape' | 'arrow' | 'table'
type Items = Record<string, NoteItem>
interface Camera {
  x: number
  y: number
  z: number
}
interface Box {
  x: number
  y: number
  w: number
  h: number
}
type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'e' | 'w' | 'start' | 'end' | 'move'

const MIN_Z = 0.1
const MAX_Z = 4
/** Apple's default for things that move: settles without wobble. */
const SETTLE = { type: 'spring', bounce: 0, duration: 0.35 } as const
const POP = { type: 'spring', bounce: 0.3, duration: 0.4 } as const
const CLIP_MARK = 'taskie-canvas:'

const uid = () => crypto.randomUUID()
const clampZ = (z: number) => Math.min(MAX_Z, Math.max(MIN_Z, z))
const intersects = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const normBox = (x1: number, y1: number, x2: number, y2: number): Box => ({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) })
/** Text and tables size their own height; they only resize sideways. */
const autoHeight = (k: ItemKind) => k === 'text' || k === 'table'
const editableText = (k: ItemKind) => k === 'text' || k === 'sticky' || k === 'shape'

function unionBox(items: NoteItem[]): Box | null {
  if (!items.length) return null
  let x1 = Infinity
  let y1 = Infinity
  let x2 = -Infinity
  let y2 = -Infinity
  for (const i of items) {
    const b = boxOf(i)
    x1 = Math.min(x1, b.x)
    y1 = Math.min(y1, b.y)
    x2 = Math.max(x2, b.x + b.w)
    y2 = Math.max(y2, b.y + b.h)
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: 'select', label: 'Select', key: 'V', icon: <path d="M5 3.5 15.5 9l-4.6 1.4-2 4.6z" strokeLinejoin="round" /> },
  { id: 'hand', label: 'Move around', key: 'H', icon: <path d="M7 10V4.8a1.3 1.3 0 0 1 2.6 0V9m0-.3V3.6a1.3 1.3 0 0 1 2.6 0V9m0-1.8a1.3 1.3 0 0 1 2.6 0v4.4c0 3-2.2 5.2-5.2 5.2-2.2 0-3.5-1-4.8-3L3.3 10.6a1.3 1.3 0 0 1 2.1-1.5L7 11" strokeLinecap="round" strokeLinejoin="round" /> },
  { id: 'text', label: 'Text', key: 'T', icon: <path d="M4.5 5V3.8h11V5M10 3.8v12.4M7.8 16.2h4.4" strokeLinecap="round" /> },
  { id: 'sticky', label: 'Sticky note', key: 'S', icon: <path d="M3.5 4.5a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v7.5l-4.5 4.5H4.5a1 1 0 0 1-1-1zM12 16.5V13a1 1 0 0 1 1-1h3.5" strokeLinejoin="round" /> },
  { id: 'pen', label: 'Pen', key: 'P', icon: <path d="m13.6 3.6 2.8 2.8-9.3 9.3-3.6.8.8-3.6zM12 5.2l2.8 2.8" strokeLinejoin="round" strokeLinecap="round" /> },
  { id: 'shape', label: 'Shape', key: 'R', icon: <><rect x="3" y="3" width="8.5" height="8.5" rx="2" /><circle cx="13.2" cy="13.2" r="4" /></> },
  { id: 'arrow', label: 'Arrow', key: 'A', icon: <path d="M4 16 16 4m0 0H9.5M16 4v6.5" strokeLinecap="round" strokeLinejoin="round" /> },
  { id: 'table', label: 'Table', key: 'G', icon: <><rect x="3" y="4" width="14" height="12" rx="2" /><path d="M3 8.3h14M3 12.2h14M8 4v12M12.5 4v12" /></> },
]

// ---------- the canvas ----------

export function NoteCanvas({
  note: initial,
  me,
  member,
  onClose,
}: {
  note: Note
  me: Member
  member: (id: string) => Member | undefined
  onClose: () => void
}) {
  const [note, setNote] = useState(initial)
  const isOwner = note.ownerId === me.id
  const canEdit = isOwner || note.sharing === 'edit'

  const [items, setItemsState] = useState<Items>({})
  const itemsRef = useRef<Items>({})
  const [loaded, setLoaded] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [tool, setToolState] = useState<Tool>('select')
  const [spaceHand, setSpaceHand] = useState(false)
  const [cam, setCamState] = useState<Camera>({ x: 0, y: 0, z: 1 })
  const camRef = useRef(cam)
  const [editing, setEditing] = useState<string | null>(null)
  const [cell, setCell] = useState<[number, number] | null>(null)
  /** Table cells picked for colouring: click, drag across, or Shift+click */
  const [cellSel, setCellSel] = useState<(CellRange & { id: string }) | null>(null)
  const [dragging, setDragging] = useState(false)
  const [marquee, setMarquee] = useState<Box | null>(null)
  const [live, setLive] = useState<{ kind: 'pen'; points: [number, number, number][] } | { kind: 'shape' | 'arrow'; box: Box; from: [number, number]; to: [number, number] } | null>(null)
  const [save, setSave] = useState<'saved' | 'saving' | 'error'>('saved')
  const [uploading, setUploading] = useState(0)
  const fresh = useRef(new Set<string>())

  // Tool settings, remembered while the canvas is open
  const [ink, setInk] = useState<InkColor>('ink')
  const [stickyColor, setStickyColor] = useState<StickyColor>('yellow')
  const [penSize, setPenSize] = useState(4)
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rect')

  const viewRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const setCam = useCallback((c: Camera) => {
    camRef.current = c
    setCamState(c)
  }, [])
  const setTool = (t: Tool) => {
    setToolState(t)
    if (t !== 'select') {
      setEditing(null)
      setCell(null)
    }
  }
  const handActive = tool === 'hand' || spaceHand

  // ----- saving: only what changed, shortly after it changed -----
  const dirty = useRef(new Set<string>())
  const removed = useRef(new Set<string>())
  const saveTimer = useRef<number | undefined>(undefined)
  const busyIds = useRef(new Set<string>()) // being dragged or typed in: ignore remote copies

  const flush = useCallback(async () => {
    window.clearTimeout(saveTimer.current)
    if (!dirty.current.size && !removed.current.size) return
    const ids = [...dirty.current]
    const gone = [...removed.current]
    dirty.current.clear()
    removed.current.clear()
    const rows = ids.map((id) => itemsRef.current[id]).filter(Boolean)
    setSave('saving')
    try {
      await saveItems(note.id, rows, gone)
      setSave(dirty.current.size || removed.current.size ? 'saving' : 'saved')
    } catch {
      ids.forEach((id) => dirty.current.add(id))
      gone.forEach((id) => removed.current.add(id))
      setSave('error')
      saveTimer.current = window.setTimeout(() => void flush(), 3000)
    }
  }, [note.id])

  const schedule = useCallback(() => {
    setSave('saving')
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => void flush(), 400)
  }, [flush])

  // Save straight away when leaving.
  useEffect(() => () => void flush(), [flush])
  useEffect(() => {
    const before = () => void flush()
    addEventListener('pagehide', before)
    return () => removeEventListener('pagehide', before)
  }, [flush])

  /** Replace the items; everything that differs is saved. */
  const apply = useCallback(
    (next: Items) => {
      const prev = itemsRef.current
      if (next === prev) return
      for (const id in next) if (prev[id] !== next[id]) {
        dirty.current.add(id)
        removed.current.delete(id)
      }
      for (const id in prev) if (!(id in next)) {
        removed.current.add(id)
        dirty.current.delete(id)
      }
      itemsRef.current = next
      setItemsState(next)
      schedule()
    },
    [schedule],
  )

  // ----- undo / redo -----
  const undoStack = useRef<Items[]>([])
  const redoStack = useRef<Items[]>([])
  const remember = (snapshot: Items = itemsRef.current) => {
    undoStack.current.push(snapshot)
    if (undoStack.current.length > 100) undoStack.current.shift()
    redoStack.current = []
  }
  const commit = (next: Items) => {
    remember()
    apply(next)
  }
  const undo = () => {
    const prev = undoStack.current.pop()
    if (!prev) return
    redoStack.current.push(itemsRef.current)
    setEditing(null)
    apply(prev)
    setSelected((s) => s.filter((id) => id in prev))
  }
  const redo = () => {
    const next = redoStack.current.pop()
    if (!next) return
    undoStack.current.push(itemsRef.current)
    apply(next)
    setSelected((s) => s.filter((id) => id in next))
  }

  const update = (id: string, patch: Partial<NoteItem> | ((i: NoteItem) => Partial<NoteItem>), history = true) => {
    const cur = itemsRef.current[id]
    if (!cur) return
    const next = { ...itemsRef.current, [id]: { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) } }
    if (history) commit(next)
    else apply(next)
  }
  const updateMany = (ids: string[], fn: (i: NoteItem) => Partial<NoteItem>) => {
    const next = { ...itemsRef.current }
    for (const id of ids) if (next[id]) next[id] = { ...next[id], ...fn(next[id]) }
    commit(next)
  }
  const maxZ = () => Object.values(itemsRef.current).reduce((m, i) => Math.max(m, i.z), 0)

  const add = (item: Omit<NoteItem, 'z'>, select = true) => {
    const full = { ...item, z: maxZ() + 1 }
    fresh.current.add(full.id)
    commit({ ...itemsRef.current, [full.id]: full })
    if (select) setSelected([full.id])
    return full
  }
  const removeIds = (ids: string[]) => {
    if (!ids.length) return
    const next = { ...itemsRef.current }
    ids.forEach((id) => delete next[id])
    commit(next)
    setSelected([])
    setEditing(null)
  }

  // ----- loading & live updates -----
  useEffect(() => {
    let alive = true
    fetchItems(note.id)
      .then((list) => {
        if (!alive) return
        const map: Items = {}
        list.forEach((i) => (map[i.id] = i))
        itemsRef.current = map
        setItemsState(map)
        setLoaded(true)
      })
      .catch(() => {
        toast('Couldn’t open this canvas')
        onClose()
      })
    const off = subscribeNote(note.id, {
      item: (row) => {
        if (row.updated_by === me.id || dirty.current.has(row.id) || busyIds.current.has(row.id)) return
        const next = { ...itemsRef.current, [row.id]: toItem(row) }
        itemsRef.current = next
        setItemsState(next)
      },
      remove: (id) => {
        if (!(id in itemsRef.current) || dirty.current.has(id)) return
        const next = { ...itemsRef.current }
        delete next[id]
        itemsRef.current = next
        setItemsState(next)
        setSelected((s) => s.filter((x) => x !== id))
      },
      note: (n) => setNote(n),
      gone: () => {
        toast('This canvas was deleted')
        onClose()
      },
    })
    return () => {
      alive = false
      off()
    }
  }, [note.id])

  // Lost edit access (owner made it view-only or private): stop editing.
  useEffect(() => {
    if (!canEdit) {
      setTool(tool === 'hand' ? 'hand' : 'select')
      setEditing(null)
    }
  }, [canEdit])

  // ----- camera -----
  const viewRect = () => viewRef.current!.getBoundingClientRect()
  const toWorld = (sx: number, sy: number) => {
    const r = viewRect()
    const c = camRef.current
    return [(sx - r.left - c.x) / c.z, (sy - r.top - c.y) / c.z] as [number, number]
  }
  const zoomAt = (z: number, sx: number, sy: number) => {
    const r = viewRect()
    const c = camRef.current
    const nz = clampZ(z)
    const px = sx - r.left
    const py = sy - r.top
    setCam({ z: nz, x: px - ((px - c.x) / c.z) * nz, y: py - ((py - c.y) / c.z) * nz })
  }
  const camAnim = useRef<{ stop: () => void } | null>(null)
  /** Glide to a camera (buttons, zoom to fit). */
  const flyTo = (to: Camera) => {
    camAnim.current?.stop()
    const from = camRef.current
    camAnim.current = animate(0, 1, {
      ...SETTLE,
      onUpdate: (t) => setCam({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t }),
    })
  }
  const fitCamera = (list: NoteItem[], maxZoom = 1): Camera => {
    const r = viewRect()
    const b = unionBox(list)
    if (!b) return { x: r.width / 2, y: r.height / 2, z: 1 }
    const pad = 96
    const z = clampZ(Math.min(maxZoom, (r.width - pad * 2) / Math.max(b.w, 1), (r.height - pad * 2 - 80) / Math.max(b.h, 1)))
    return { z, x: r.width / 2 - (b.x + b.w / 2) * z, y: (r.height - 40) / 2 - (b.y + b.h / 2) * z }
  }
  const zoomBy = (factor: number) => {
    const r = viewRect()
    const c = camRef.current
    const nz = clampZ(c.z * factor)
    const px = r.width / 2
    const py = r.height / 2
    flyTo({ z: nz, x: px - ((px - c.x) / c.z) * nz, y: py - ((py - c.y) / c.z) * nz })
  }
  const zoomToFit = () => flyTo(fitCamera(Object.values(itemsRef.current), 2))

  // First view: everything on the canvas, or the middle of an empty one.
  useLayoutEffect(() => {
    if (loaded) setCam(fitCamera(Object.values(itemsRef.current)))
  }, [loaded])

  // Trackpad: scroll pans, pinch (ctrl + wheel) zooms around the pointer.
  useEffect(() => {
    const el = viewRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('[data-canvas-ui]')) return
      e.preventDefault()
      camAnim.current?.stop()
      const c = camRef.current
      if (e.ctrlKey || e.metaKey) zoomAt(c.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY)
      else setCam({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // ----- pointer gestures -----
  type Gesture =
    | { kind: 'pan'; sx: number; sy: number; cam: Camera }
    | { kind: 'pinch'; d0: number; mid0: [number, number]; cam: Camera }
    | { kind: 'move'; wx: number; wy: number; orig: Items; moved: boolean; snapshot: Items; touch: boolean }
    | { kind: 'resize'; id: string; handle: Handle; wx: number; wy: number; orig: NoteItem; snapshot: Items }
    | { kind: 'marquee'; wx: number; wy: number; base: string[] }
    | { kind: 'pen'; points: [number, number, number][] }
    | { kind: 'create'; tool: 'shape' | 'arrow'; wx: number; wy: number }
    | { kind: 'cells'; id: string }
  const gesture = useRef<Gesture | null>(null)
  const pointers = useRef(new Map<number, [number, number]>())

  const endGesture = () => {
    const g = gesture.current
    gesture.current = null
    busyIds.current.clear()
    setDragging(false)
    setMarquee(null)
    return g
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-canvas-ui]')) return
    if (e.button !== 0 && e.button !== 1) return
    camAnim.current?.stop()
    viewRef.current!.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, [e.clientX, e.clientY])

    // Two fingers: pinch to zoom and pan, whatever else was going on.
    if (pointers.current.size === 2) {
      const g = gesture.current
      if (g?.kind === 'move' && g.moved) apply(g.snapshot) // put things back; that was the start of a pinch
      const [[ax, ay], [bx, by]] = [...pointers.current.values()]
      gesture.current = { kind: 'pinch', d0: Math.hypot(bx - ax, by - ay), mid0: [(ax + bx) / 2, (ay + by) / 2], cam: camRef.current }
      setLive(null)
      return
    }

    const [wx, wy] = toWorld(e.clientX, e.clientY)
    const target = e.target as HTMLElement
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle as Handle | undefined
    const itemId = target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId
    const touch = e.pointerType === 'touch'
    // A stylus always draws (Apple Pencil); fingers scroll.
    const effTool: Tool = e.pointerType === 'pen' && canEdit && tool === 'select' ? 'pen' : tool

    if (e.button === 1 || handActive || (!canEdit && !itemId)) {
      gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, cam: camRef.current }
      return
    }

    if (editing) {
      setEditing(null)
      setCell(null)
    }

    if (handle === 'move' && canEdit) {
      // The grip above a selected table: move it (dragging inside picks cells).
      const orig: Items = {}
      selected.forEach((id) => itemsRef.current[id] && (orig[id] = itemsRef.current[id]))
      selected.forEach((id) => busyIds.current.add(id))
      setCellSel(null)
      gesture.current = { kind: 'move', wx, wy, orig, moved: false, snapshot: itemsRef.current, touch }
      return
    }
    if (handle && canEdit) {
      const id = selected[0]
      const orig = itemsRef.current[id]
      if (!orig) return
      busyIds.current.add(id)
      gesture.current = { kind: 'resize', id, handle, wx, wy, orig, snapshot: itemsRef.current }
      setDragging(true)
      return
    }

    if (effTool === 'pen') {
      gesture.current = { kind: 'pen', points: [[wx, wy, e.pressure || 0.5]] }
      setLive({ kind: 'pen', points: [[wx, wy, e.pressure || 0.5]] })
      return
    }

    if (effTool === 'shape' || effTool === 'arrow') {
      gesture.current = { kind: 'create', tool: effTool, wx, wy }
      return
    }

    if (effTool === 'text' || effTool === 'sticky' || effTool === 'table') {
      // placed on pointer up (a tap), see onPointerUp
      gesture.current = { kind: 'marquee', wx, wy, base: [] }
      return
    }

    // Select tool
    // A table that's already selected: press on a cell to pick cells (drag across, Shift to extend).
    const cellAttr = target.closest<HTMLElement>('[data-cell]')?.dataset.cell
    if (itemId && cellAttr && canEdit && selected.length === 1 && selected[0] === itemId && itemsRef.current[itemId]?.kind === 'table') {
      const [r, c] = cellAttr.split(',').map(Number) as [number, number]
      if (e.shiftKey && cellSel?.id === itemId) setCellSel({ ...cellSel, b: [r, c] })
      else setCellSel({ id: itemId, a: [r, c], b: [r, c] })
      gesture.current = { kind: 'cells', id: itemId }
      return
    }
    if (itemId) {
      let sel = selected
      if (e.shiftKey || e.metaKey) {
        sel = sel.includes(itemId) ? sel.filter((x) => x !== itemId) : [...sel, itemId]
        setSelected(sel)
        if (!sel.includes(itemId)) return
      } else if (!sel.includes(itemId)) {
        sel = [itemId]
        setSelected(sel)
      }
      if (!canEdit) return
      const orig: Items = {}
      sel.forEach((id) => itemsRef.current[id] && (orig[id] = itemsRef.current[id]))
      sel.forEach((id) => busyIds.current.add(id))
      gesture.current = { kind: 'move', wx, wy, orig, moved: false, snapshot: itemsRef.current, touch }
      return
    }

    // Empty canvas: fingers pan, mouse draws a selection box.
    if (touch) {
      setSelected([])
      gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, cam: camRef.current }
      return
    }
    const base = e.shiftKey ? selected : []
    if (!e.shiftKey) setSelected([])
    gesture.current = { kind: 'marquee', wx, wy, base }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, [e.clientX, e.clientY])
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch') {
      const pts = [...pointers.current.values()]
      if (pts.length < 2) return
      const [[ax, ay], [bx, by]] = pts
      const d = Math.hypot(bx - ax, by - ay)
      const mid: [number, number] = [(ax + bx) / 2, (ay + by) / 2]
      const r = viewRect()
      const nz = clampZ(g.cam.z * (d / g.d0))
      // Keep the canvas point under the fingers' midpoint under it.
      const wx = (g.mid0[0] - r.left - g.cam.x) / g.cam.z
      const wy = (g.mid0[1] - r.top - g.cam.y) / g.cam.z
      setCam({ z: nz, x: mid[0] - r.left - wx * nz, y: mid[1] - r.top - wy * nz })
      return
    }
    if (g.kind === 'pan') {
      setCam({ ...g.cam, x: g.cam.x + e.clientX - g.sx, y: g.cam.y + e.clientY - g.sy })
      return
    }
    const [wx, wy] = toWorld(e.clientX, e.clientY)
    if (g.kind === 'pen') {
      // Coalesced events: every sample the hardware gave us, for smooth fast strokes.
      const evts = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent]
      for (const ev of evts) {
        const [x, y] = toWorld(ev.clientX, ev.clientY)
        g.points.push([x, y, ev.pressure || 0.5])
      }
      setLive({ kind: 'pen', points: [...g.points] })
      return
    }
    if (g.kind === 'create') {
      const from: [number, number] = [g.wx, g.wy]
      let to: [number, number] = [wx, wy]
      if (e.shiftKey && g.tool === 'shape') {
        const s = Math.max(Math.abs(wx - g.wx), Math.abs(wy - g.wy))
        to = [g.wx + Math.sign(wx - g.wx) * s, g.wy + Math.sign(wy - g.wy) * s]
      }
      setLive({ kind: g.tool, box: normBox(from[0], from[1], to[0], to[1]), from, to })
      return
    }
    if (g.kind === 'cells') {
      for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
        const cellEl = el.closest<HTMLElement>('[data-cell]')
        if (cellEl && cellEl.closest<HTMLElement>('[data-item-id]')?.dataset.itemId === g.id) {
          const [r, c] = cellEl.dataset.cell!.split(',').map(Number) as [number, number]
          setCellSel((cur) => (cur && cur.id === g.id && (cur.b[0] !== r || cur.b[1] !== c) ? { ...cur, b: [r, c] } : cur))
          break
        }
      }
      return
    }
    if (g.kind === 'marquee') {
      if (tool !== 'select') return
      const box = normBox(g.wx, g.wy, wx, wy)
      if (box.w < 3 && box.h < 3) return
      setMarquee(box)
      const hit = Object.values(itemsRef.current)
        .filter((i) => intersects(box, boxOf(i)))
        .map((i) => i.id)
      setSelected([...new Set([...g.base, ...hit])])
      return
    }
    if (g.kind === 'move') {
      const dx = wx - g.wx
      const dy = wy - g.wy
      if (!g.moved) {
        if (Math.hypot(dx * camRef.current.z, dy * camRef.current.z) < (g.touch ? 6 : 3)) return
        g.moved = true
        setDragging(true)
      }
      const next = { ...itemsRef.current }
      for (const id in g.orig) next[id] = { ...g.orig[id], x: g.orig[id].x + dx, y: g.orig[id].y + dy }
      apply(next)
      return
    }
    if (g.kind === 'resize') {
      const o = g.orig
      const dx = wx - g.wx
      const dy = wy - g.wy
      if (g.handle === 'start' || g.handle === 'end') {
        const sx = o.x
        const sy = o.y
        const ex = o.x + (o.data.dx ?? 0)
        const ey = o.y + (o.data.dy ?? 0)
        const [nsx, nsy, nex, ney] = g.handle === 'start' ? [sx + dx, sy + dy, ex, ey] : [sx, sy, ex + dx, ey + dy]
        update(o.id, { x: nsx, y: nsy, data: { ...o.data, dx: nex - nsx, dy: ney - nsy } }, false)
        return
      }
      const MIN = 24
      let { x, y, w, h } = o
      if (g.handle.includes('e')) w = Math.max(MIN, o.w + dx)
      if (g.handle.includes('w')) {
        w = Math.max(MIN, o.w - dx)
        x = o.x + o.w - w
      }
      if (g.handle.includes('s')) h = Math.max(MIN, o.h + dy)
      if (g.handle.includes('n')) {
        h = Math.max(MIN, o.h - dy)
        y = o.y + o.h - h
      }
      // Photos and drawings keep their shape (hold Shift to stretch).
      if ((o.kind === 'image' || o.kind === 'pen') && !e.shiftKey && g.handle.length === 2) {
        const ratio = o.w / Math.max(o.h, 1)
        if (Math.abs(w - o.w) / o.w > Math.abs(h - o.h) / o.h) h = w / ratio
        else w = h * ratio
        if (g.handle.includes('w')) x = o.x + o.w - w
        if (g.handle.includes('n')) y = o.y + o.h - h
      }
      const patch: Partial<NoteItem> = { x, y, w, h: autoHeight(o.kind) ? o.h : h }
      if (o.kind === 'pen') {
        const sx = w / Math.max(o.w, 1)
        const sy = h / Math.max(o.h, 1)
        patch.data = { ...o.data, points: (o.data.points ?? []).map(([px, py, pp]) => [px * sx, py * sy, pp]) }
      }
      update(o.id, patch, false)
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch') {
      // Lifting one finger of a pinch: carry on panning with the other.
      if (pointers.current.size === 1) {
        const [[x, y]] = [...pointers.current.values()]
        gesture.current = { kind: 'pan', sx: x, sy: y, cam: camRef.current }
      } else endGesture()
      return
    }
    if (pointers.current.size) return
    endGesture()
    const [wx, wy] = toWorld(e.clientX, e.clientY)

    if (g.kind === 'move') {
      if (g.moved) remember(g.snapshot)
      return
    }
    if (g.kind === 'resize') {
      if (itemsRef.current[g.id] !== g.snapshot[g.id]) remember(g.snapshot)
      return
    }
    if (g.kind === 'pen') {
      setLive(null)
      const pts = g.points
      if (pts.length < 2) pts.push([pts[0][0] + 0.5, pts[0][1] + 0.5, pts[0][2]])
      const xs = pts.map((p) => p[0])
      const ys = pts.map((p) => p[1])
      const pad = penSize
      const x = Math.min(...xs) - pad
      const y = Math.min(...ys) - pad
      const w = Math.max(...xs) - x + pad
      const h = Math.max(...ys) - y + pad
      add({ id: uid(), kind: 'pen', x, y, w, h, data: { points: pts.map(([px, py, pp]) => [px - x, py - y, pp]), color: ink, stroke: penSize } }, false)
      return
    }
    if (g.kind === 'create') {
      setLive(null)
      const moved = Math.hypot(wx - g.wx, wy - g.wy) * camRef.current.z > 6
      if (g.tool === 'arrow') {
        if (moved) add({ id: uid(), kind: 'arrow', x: g.wx, y: g.wy, w: 0, h: 0, data: { dx: wx - g.wx, dy: wy - g.wy, color: ink } })
      } else {
        const box = moved ? normBox(g.wx, g.wy, wx, wy) : { x: g.wx - 80, y: g.wy - 55, w: 160, h: 110 }
        add({ id: uid(), kind: 'shape', ...box, w: Math.max(box.w, 24), h: Math.max(box.h, 24), data: { shape: shapeKind, color: ink, fill: true, text: '' } })
      }
      setTool('select')
      return
    }
    if (g.kind === 'marquee' && tool !== 'select') {
      // Tap to place
      if (tool === 'text') {
        const it = add({ id: uid(), kind: 'text', x: wx - 4, y: wy - 14, w: 280, h: 30, data: { text: '', color: ink, size: 'm' } })
        setEditing(it.id)
      } else if (tool === 'sticky') {
        const it = add({ id: uid(), kind: 'sticky', x: wx - 100, y: wy - 100, w: 200, h: 200, data: { text: '', color: stickyColor } })
        setEditing(it.id)
      } else if (tool === 'table') {
        const it = add({ id: uid(), kind: 'table', x: wx - 210, y: wy - 60, w: 420, h: 120, data: { rows: [['', '', ''], ['', '', ''], ['', '', '']] } })
        setEditing(it.id)
        setCell([0, 0])
      }
      setTool('select')
    }
  }

  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    const g = endGesture()
    setLive(null)
    if (g?.kind === 'move' && g.moved) apply(g.snapshot)
  }

  /**
   * What's really under the pointer. The canvas captures the pointer while you press (so drags keep
   * tracking), which makes the browser report clicks on the canvas itself rather than the item.
   */
  const hitAt = (x: number, y: number) => {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el.closest('[data-canvas-ui]')) return { ui: true as const }
      const item = el.closest<HTMLElement>('[data-item-id]')
      if (item) return { itemId: item.dataset.itemId!, cell: el.closest<HTMLElement>('[data-cell]')?.dataset.cell }
    }
    return {}
  }

  const onDoubleClick = (e: React.MouseEvent) => {
    if (!canEdit) return
    const hit = hitAt(e.clientX, e.clientY)
    if ('ui' in hit) return
    const itemId = hit.itemId
    if (itemId) {
      const it = itemsRef.current[itemId]
      if (!it) return
      if (editableText(it.kind)) {
        setSelected([itemId])
        setEditing(itemId)
      } else if (it.kind === 'table') {
        const c = hit.cell?.split(',').map(Number)
        setSelected([itemId])
        setEditing(itemId)
        setCell(c ? [c[0], c[1]] : [0, 0])
      }
      return
    }
    // Double-click empty canvas: start writing there.
    const [wx, wy] = toWorld(e.clientX, e.clientY)
    const it = add({ id: uid(), kind: 'text', x: wx - 4, y: wy - 14, w: 280, h: 30, data: { text: '', color: ink, size: 'm' } })
    setEditing(it.id)
  }

  // Finished typing: empty text disappears.
  const endEdit = (id: string) => {
    busyIds.current.delete(id)
    setEditing((cur) => (cur === id ? null : cur))
    setCell(null)
    const it = itemsRef.current[id]
    if (it?.kind === 'text' && !(it.data.text ?? '').trim()) {
      const next = { ...itemsRef.current }
      delete next[id]
      apply(next)
      setSelected((s) => s.filter((x) => x !== id))
    }
  }
  // Typing: one undo step per editing session, not per letter.
  const typingSnapshot = useRef<Items | null>(null)
  useEffect(() => {
    if (editing) {
      typingSnapshot.current = itemsRef.current
      busyIds.current.add(editing)
    } else if (typingSnapshot.current) {
      const snap = typingSnapshot.current
      typingSnapshot.current = null
      if (Object.keys(snap).some((id) => snap[id] !== itemsRef.current[id]) || Object.keys(snap).length !== Object.keys(itemsRef.current).length) remember(snap)
    }
  }, [editing])

  // ----- images -----
  const addImages = async (files: File[], at?: [number, number]) => {
    const images = files.filter((f) => f.type.startsWith('image/'))
    if (!images.length || !canEdit) return
    const r = viewRect()
    const [cx, cy] = at ?? toWorld(r.left + r.width / 2, r.top + r.height / 2)
    setUploading((n) => n + images.length)
    let offset = 0
    for (const file of images) {
      const id = uid()
      try {
        const { path, ratio, width } = await uploadImage(note.id, id, file)
        const w = Math.min(520, width)
        const h = w / ratio
        add({ id, kind: 'image', x: cx - w / 2 + offset, y: cy - h / 2 + offset, w, h, data: { path, ratio } })
        offset += 24
      } catch {
        toast('Couldn’t add that image')
      } finally {
        setUploading((n) => n - 1)
      }
    }
  }

  // ----- keyboard, copy & paste -----
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e) => {
    const el = e.target as HTMLElement
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return
    const mod = e.metaKey || e.ctrlKey
    const k = e.key.toLowerCase()
    const sel = selectedRef.current
    if (k === ' ' && !e.repeat) {
      setSpaceHand(true)
      e.preventDefault()
      return
    }
    if (mod && k === 'z') {
      e.preventDefault()
      if (!canEdit) return
      if (e.shiftKey) redo()
      else undo()
      return
    }
    if (mod && k === 'y') {
      e.preventDefault()
      if (canEdit) redo()
      return
    }
    if (mod && k === 'a') {
      e.preventDefault()
      setSelected(Object.keys(itemsRef.current))
      return
    }
    if (mod && k === 'd') {
      e.preventDefault()
      if (canEdit) duplicate(sel)
      return
    }
    if (mod && (k === '=' || k === '+')) return e.preventDefault(), zoomBy(1.25)
    if (mod && k === '-') return e.preventDefault(), zoomBy(0.8)
    if (mod && k === '0') {
      e.preventDefault()
      const r = viewRect()
      const c = camRef.current
      return flyTo({ z: 1, x: r.width / 2 - ((r.width / 2 - c.x) / c.z), y: r.height / 2 - ((r.height / 2 - c.y) / c.z) })
    }
    if (e.shiftKey && k === '!') return zoomToFit()
    if (mod) return
    if ((k === 'backspace' || k === 'delete') && cellSel && canEdit) {
      // Picked cells: clear what's in them (the table stays).
      e.preventDefault()
      clearCells()
      return
    }
    if ((k === 'backspace' || k === 'delete') && sel.length && canEdit) {
      e.preventDefault()
      removeIds(sel)
      return
    }
    if (k === 'escape') {
      if (cellSel) setCellSel(null)
      else if (sel.length) setSelected([])
      else setTool('select')
      return
    }
    if (k.startsWith('arrow') && sel.length && canEdit) {
      e.preventDefault()
      const step = e.shiftKey ? 10 : 1
      const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0
      const dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0
      updateMany(sel, (i) => ({ x: i.x + dx, y: i.y + dy }))
      return
    }
    if (k === 'enter' && sel.length === 1 && canEdit) {
      const it = itemsRef.current[sel[0]]
      if (it && (editableText(it.kind) || it.kind === 'table')) {
        e.preventDefault()
        setEditing(it.id)
        if (it.kind === 'table') setCell([0, 0])
      }
      return
    }
    const t = TOOLS.find((x) => x.key.toLowerCase() === k)
    if (t && (canEdit || t.id === 'select' || t.id === 'hand')) setTool(t.id)
    else if (k === 'i' && canEdit) fileRef.current?.click()
  }
  useEffect(() => {
    const down = (e: KeyboardEvent) => keyRef.current(e)
    const up = (e: KeyboardEvent) => e.key === ' ' && setSpaceHand(false)
    addEventListener('keydown', down)
    addEventListener('keyup', up)
    return () => {
      removeEventListener('keydown', down)
      removeEventListener('keyup', up)
    }
  }, [])

  // ----- colours -----
  /** Text, fill or border colour for the selection (or just the picked cells). */
  const applyColor = (target: ColorTarget, color: InkColor | StickyColor | 'none') => {
    const styleCells = (i: NoteItem, keys: string[]) => {
      const cells = { ...(i.data.cells ?? {}) }
      for (const k of keys) {
        const st = { ...cells[k], [target]: color === 'none' ? undefined : color }
        if (!st.fill && !st.text && !st.border) delete cells[k]
        else cells[k] = st
      }
      return { data: { ...i.data, cells } }
    }
    if (cellSel) {
      update(cellSel.id, (i) => styleCells(i, rangeKeys(cellSel)))
      return
    }
    updateMany(selected, (i): Partial<NoteItem> => {
      const d = i.data
      switch (i.kind) {
        case 'text':
          return target === 'text' && color !== 'none' ? { data: { ...d, color } } : {}
        case 'sticky':
          if (target === 'fill' && color !== 'none' && STICKY_ORDER.includes(color as StickyColor)) return { data: { ...d, color } }
          if (target === 'text' && color !== 'none') return { data: { ...d, textColor: color as InkColor } }
          return {}
        case 'shape':
          if (target === 'border' && color !== 'none') return { data: { ...d, color } }
          if (target === 'text' && color !== 'none') return { data: { ...d, textColor: color as InkColor } }
          if (target === 'fill') return { data: { ...d, fill: color !== 'none', fillColor: color as StickyColor | 'none' } }
          return {}
        case 'pen':
        case 'arrow':
          return target === 'border' && color !== 'none' ? { data: { ...d, color } } : {}
        case 'table': {
          const rows = d.rows ?? [['']]
          return styleCells(i, rows.flatMap((row, r) => row.map((_, c) => `${r},${c}`)))
        }
        default:
          return {}
      }
    })
  }
  const clearCells = () => {
    if (!cellSel) return
    const keys = new Set(rangeKeys(cellSel))
    update(cellSel.id, (i) => ({ data: { ...i.data, rows: (i.data.rows ?? []).map((row, r) => row.map((v, c) => (keys.has(`${r},${c}`) ? '' : v))) } }))
  }
  // Picked cells belong to one selected table that isn't being typed in.
  useEffect(() => {
    if (cellSel && (editing || selected.length !== 1 || selected[0] !== cellSel.id)) setCellSel(null)
  }, [selected, editing])

  const duplicate = (ids: string[]) => {
    if (!ids.length) return
    const next = { ...itemsRef.current }
    let z = maxZ()
    const made: string[] = []
    for (const id of ids) {
      const o = next[id]
      if (!o) continue
      const copy = { ...o, id: uid(), x: o.x + 24, y: o.y + 24, z: ++z }
      fresh.current.add(copy.id)
      next[copy.id] = copy
      made.push(copy.id)
    }
    commit(next)
    setSelected(made)
  }

  useEffect(() => {
    const typing = () => {
      const el = document.activeElement as HTMLElement | null
      return !!el && (/^(INPUT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable)
    }
    const onCopy = (e: ClipboardEvent) => {
      if (typing()) return
      const list = selectedRef.current.map((id) => itemsRef.current[id]).filter(Boolean)
      if (!list.length) return
      e.preventDefault()
      e.clipboardData?.setData('text/plain', CLIP_MARK + JSON.stringify(list))
      if (e.type === 'cut' && canEdit) removeIds(list.map((i) => i.id))
    }
    const onPaste = (e: ClipboardEvent) => {
      if (typing() || !canEdit) return
      const files = [...(e.clipboardData?.files ?? [])]
      if (files.some((f) => f.type.startsWith('image/'))) {
        e.preventDefault()
        void addImages(files)
        return
      }
      const text = e.clipboardData?.getData('text/plain') ?? ''
      if (!text) return
      e.preventDefault()
      if (text.startsWith(CLIP_MARK)) {
        try {
          const list = JSON.parse(text.slice(CLIP_MARK.length)) as NoteItem[]
          const next = { ...itemsRef.current }
          let z = maxZ()
          const made: string[] = []
          for (const o of list) {
            const copy = { ...o, id: uid(), x: o.x + 32, y: o.y + 32, z: ++z }
            fresh.current.add(copy.id)
            next[copy.id] = copy
            made.push(copy.id)
          }
          commit(next)
          setSelected(made)
        } catch {
          /* not ours after all */
        }
        return
      }
      const r = viewRect()
      const [cx, cy] = toWorld(r.left + r.width / 2, r.top + r.height / 2)
      add({ id: uid(), kind: 'text', x: cx - 140, y: cy - 15, w: 280, h: 30, data: { text: text.slice(0, 5000), color: ink, size: 'm' } })
    }
    addEventListener('copy', onCopy)
    addEventListener('cut', onCopy)
    addEventListener('paste', onPaste)
    return () => {
      removeEventListener('copy', onCopy)
      removeEventListener('cut', onCopy)
      removeEventListener('paste', onPaste)
    }
  }, [canEdit, ink])

  // ----- what's on screen -----
  const sorted = useMemo(() => Object.values(items).sort((a, b) => a.z - b.z), [items])
  const selItems = selected.map((id) => items[id]).filter(Boolean)
  const selBox = unionBox(selItems)
  const single = selItems.length === 1 ? selItems[0] : null
  const screenBox = selBox && { x: selBox.x * cam.z + cam.x, y: selBox.y * cam.z + cam.y, w: selBox.w * cam.z, h: selBox.h * cam.z }
  const empty = loaded && sorted.length === 0

  const cursor = handActive
    ? gesture.current?.kind === 'pan'
      ? 'grabbing'
      : 'grab'
    : tool === 'pen' || tool === 'shape' || tool === 'arrow'
      ? 'crosshair'
      : tool === 'text'
        ? 'text'
        : tool === 'sticky' || tool === 'table'
          ? 'copy'
          : 'default'

  // Dots that move and scale with the canvas.
  const dot = Math.max(8, 24 * cam.z)
  const bg = {
    backgroundImage: 'radial-gradient(var(--pattern-dot) 1.1px, transparent 1.4px)',
    backgroundSize: `${dot}px ${dot}px`,
    backgroundPosition: `${cam.x}px ${cam.y}px`,
  }

  return createPortal(
    <motion.div
      role="dialog"
      aria-label={`Canvas: ${note.title}`}
      initial={{ opacity: 0, scale: 0.985 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.985, transition: { duration: 0.18 } }}
      transition={SETTLE}
      className="fixed inset-0 z-[60] overflow-hidden bg-[var(--bg)]"
    >
      <div
        ref={viewRef}
        className="absolute inset-0 touch-none select-none"
        style={{ ...bg, cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={(e) => canEdit && e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void addImages([...e.dataTransfer.files], toWorld(e.clientX, e.clientY))
        }}
      >
        <div className="absolute top-0 left-0 origin-top-left" style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})` }}>
          <AnimatePresence>
            {sorted.map((it) => {
              const isFresh = fresh.current.has(it.id)
              const box = it.kind === 'arrow' ? { left: it.x, top: it.y, width: 0, height: 0 } : { left: it.x, top: it.y, width: it.w, height: autoHeight(it.kind) ? undefined : it.h }
              return (
                <motion.div
                  key={it.id}
                  data-item-id={it.kind === 'arrow' ? undefined : it.id}
                  initial={isFresh ? { opacity: 0, scale: 0.92 } : { opacity: 0 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.14 } }}
                  transition={isFresh ? POP : { duration: 0.2 }}
                  onAnimationComplete={() => fresh.current.delete(it.id)}
                  className={clsx('absolute', it.kind === 'arrow' && 'pointer-events-none')}
                  style={{ ...box, zIndex: Math.round(it.z), cursor: tool === 'select' && canEdit && !handActive ? (editing === it.id ? 'text' : 'move') : undefined }}
                >
                  <ItemView
                    item={it}
                    editing={editing === it.id}
                    readOnly={!canEdit}
                    cell={editing === it.id ? cell : null}
                    range={cellSel?.id === it.id && editing !== it.id ? cellSel : null}
                    onCell={(c) => {
                      if (!c) {
                        setCell(null)
                        endEdit(it.id)
                        return
                      }
                      // Picking a cell (double-click, or a click while editing) puts the table back in editing.
                      if (!canEdit) return
                      setSelected([it.id])
                      setEditing(it.id)
                      setCell(c)
                    }}
                    onText={(text, marks) => update(it.id, (i) => ({ data: { ...i.data, text, marks } }), false)}
                    onRows={(rows) => update(it.id, (i) => ({ data: { ...i.data, rows } }), false)}
                    onMeasure={(h) => {
                      const cur = itemsRef.current[it.id]
                      if (cur && Math.abs(cur.h - h) > 0.5) {
                        const next = { ...itemsRef.current, [it.id]: { ...cur, h } }
                        itemsRef.current = next
                        setItemsState(next)
                        if (canEdit) {
                          dirty.current.add(it.id)
                          schedule()
                        }
                      }
                    }}
                    onEndEdit={() => endEdit(it.id)}
                  />
                </motion.div>
              )
            })}
          </AnimatePresence>

          {/* What you're drawing right now */}
          {live?.kind === 'pen' && (
            <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1} aria-hidden>
              <path d={strokePath(live.points, penSize)} fill={INK[ink]} />
            </svg>
          )}
          {live?.kind === 'shape' && (
            <div
              className={clsx('pointer-events-none absolute border-[2.5px]', shapeKind === 'ellipse' ? 'rounded-full' : 'rounded-[12px]')}
              style={{ left: live.box.x, top: live.box.y, width: live.box.w, height: live.box.h, borderColor: INK[ink], background: `color-mix(in srgb, ${INK[ink]} 10%, transparent)` }}
            />
          )}
          {live?.kind === 'arrow' && (
            <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1} aria-hidden>
              <line x1={live.from[0]} y1={live.from[1]} x2={live.to[0]} y2={live.to[1]} stroke={INK[ink]} strokeWidth={2.5} strokeLinecap="round" />
            </svg>
          )}
        </div>

        {/* Selection, in screen space so handles stay the same size at any zoom */}
        {screenBox && !editing && !live && (
          <div aria-hidden className="pointer-events-none absolute" style={{ left: screenBox.x - 4, top: screenBox.y - 4, width: screenBox.w + 8, height: screenBox.h + 8 }}>
            {!(single?.kind === 'arrow') && <div className="absolute inset-0 rounded-[6px] border-[1.5px] border-accent" />}
            {single && canEdit && !dragging && <Handles item={single} cam={cam} box={screenBox} />}
          </div>
        )}
        {marquee && (
          <div
            aria-hidden
            className="pointer-events-none absolute rounded-[4px] border border-accent bg-accent/10"
            style={{ left: marquee.x * cam.z + cam.x, top: marquee.y * cam.z + cam.y, width: marquee.w * cam.z, height: marquee.h * cam.z }}
          />
        )}

        <AnimatePresence>
          {empty && canEdit && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={{ ...SETTLE, delay: 0.2 }}
              className="pointer-events-none absolute inset-x-0 top-[38%] text-center"
            >
              <p className="text-[22px] font-semibold tracking-[-0.01em] text-ink-2">Start your canvas</p>
              <p className="mt-1 text-[15px] text-ink-3">Double-click anywhere to write, drop in a photo, or pick a tool below.</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ----- chrome ----- */}
      <TopBar note={note} isOwner={isOwner} canEdit={canEdit} save={save} uploading={uploading} owner={member(note.ownerId)} onClose={onClose} onNote={setNote} />

      <AnimatePresence>
        {canEdit && selItems.length > 0 && !dragging && !editing && !live && screenBox && (
          <Inspector
            key="inspector"
            items={selItems}
            anchor={screenBox}
            cells={cellSel}
            onColor={applyColor}
            onSize={(s) => updateMany(selected, (i) => (i.kind === 'text' ? { data: { ...i.data, size: s } } : {}))}
            onList={(l) =>
              updateMany(selected, (i) => {
                if (i.kind !== 'text' && i.kind !== 'sticky' && i.kind !== 'shape') return {}
                const old = i.data.text ?? ''
                const text = setListStyle(old, l)
                return { data: { ...i.data, text, marks: remapMarks(old, text, i.data.marks) } }
              })
            }
            onFont={(f) => updateMany(selected, (i) => (['text', 'sticky', 'shape', 'table'].includes(i.kind) ? { data: { ...i.data, font: f === 'sans' ? undefined : f } } : {}))}
            onFlag={(f) => {
              // All selected boxes follow the first: bold all of them, or un-bold all of them.
              const first = selItems.find((i) => i.kind === 'text' || i.kind === 'sticky' || i.kind === 'shape')
              const on = !(first && allHave(first.data.text ?? '', first.data.marks, f))
              updateMany(selected, (i) => {
                if (i.kind !== 'text' && i.kind !== 'sticky' && i.kind !== 'shape') return {}
                const t = i.data.text ?? ''
                const has = allHave(t, i.data.marks, f)
                return has === on ? {} : { data: { ...i.data, marks: toggleAll(t, i.data.marks, f) } }
              })
            }}
            onShape={(s) => updateMany(selected, (i) => (i.kind === 'shape' ? { data: { ...i.data, shape: s } } : {}))}
            onStroke={(s) => updateMany(selected, (i) => (i.kind === 'pen' ? { data: { ...i.data, stroke: s } } : {}))}
            onTable={(op) =>
              single &&
              update(single.id, (i) => {
                const rows = i.data.rows ?? [['']]
                const cols = rows[0]?.length ?? 1
                const next =
                  op === 'row+'
                    ? [...rows, Array(cols).fill('')]
                    : op === 'row-'
                      ? rows.length > 1 ? rows.slice(0, -1) : rows
                      : op === 'col+'
                        ? rows.map((r) => [...r, ''])
                        : cols > 1 ? rows.map((r) => r.slice(0, -1)) : rows
                return { data: { ...i.data, rows: next }, w: op === 'col+' ? i.w + i.w / cols : op === 'col-' && cols > 1 ? i.w - i.w / cols : i.w }
              })
            }
            onFront={() => {
              let z = maxZ()
              updateMany(selected, () => ({ z: ++z }))
            }}
            onDuplicate={() => duplicate(selected)}
            onDelete={() => (cellSel ? clearCells() : removeIds(selected))}
          />
        )}
      </AnimatePresence>

      <Toolbar
        tool={handActive && tool !== 'hand' ? 'hand' : tool}
        canEdit={canEdit}
        onTool={setTool}
        onImage={() => fileRef.current?.click()}
        ink={ink}
        onInk={setInk}
        stickyColor={stickyColor}
        onStickyColor={setStickyColor}
        penSize={penSize}
        onPenSize={setPenSize}
        shapeKind={shapeKind}
        onShapeKind={setShapeKind}
      />

      <ZoomControls z={cam.z} onIn={() => zoomBy(1.25)} onOut={() => zoomBy(0.8)} onFit={zoomToFit} />

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        aria-label="Add images"
        onChange={(e) => {
          void addImages([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />
    </motion.div>,
    document.body,
  )
}

// ---------- selection handles ----------

function Handles({ item, cam, box }: { item: NoteItem; cam: Camera; box: Box }) {
  const dot = 'pointer-events-auto absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-accent bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)]'
  if (item.kind === 'arrow') {
    const sx = item.x * cam.z + cam.x - box.x + 4
    const sy = item.y * cam.z + cam.y - box.y + 4
    const ex = sx + (item.data.dx ?? 0) * cam.z
    const ey = sy + (item.data.dy ?? 0) * cam.z
    return (
      <>
        <span data-handle="start" className={clsx(dot, 'cursor-move')} style={{ left: sx, top: sy }} />
        <span data-handle="end" className={clsx(dot, 'cursor-move')} style={{ left: ex, top: ey }} />
      </>
    )
  }
  const w = box.w + 8
  const h = box.h + 8
  if (autoHeight(item.kind)) {
    // Text and tables: drag the sides to change the width; height follows the content.
    const side = 'pointer-events-auto absolute h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize rounded-full border border-accent bg-white shadow-[0_1px_3px_rgba(0,0,0,0.2)]'
    return (
      <>
        {item.kind === 'table' && (
          // Inside a selected table, dragging picks cells; this grip moves the table.
          <span
            data-handle="move"
            title="Drag to move the table"
            className="pointer-events-auto absolute -top-6 left-1/2 flex h-4 w-10 -translate-x-1/2 cursor-move items-center justify-center gap-[3px] rounded-full bg-accent shadow-[0_1px_3px_rgba(0,0,0,0.2)]"
          >
            {[0, 1, 2].map((k) => (
              <span key={k} className="size-[3px] rounded-full bg-white" />
            ))}
          </span>
        )}
        <span data-handle="w" className={side} style={{ left: 0, top: h / 2 }} />
        <span data-handle="e" className={side} style={{ left: w, top: h / 2 }} />
      </>
    )
  }
  return (
    <>
      <span data-handle="nw" className={clsx(dot, 'cursor-nwse-resize')} style={{ left: 0, top: 0 }} />
      <span data-handle="ne" className={clsx(dot, 'cursor-nesw-resize')} style={{ left: w, top: 0 }} />
      <span data-handle="sw" className={clsx(dot, 'cursor-nesw-resize')} style={{ left: 0, top: h }} />
      <span data-handle="se" className={clsx(dot, 'cursor-nwse-resize')} style={{ left: w, top: h }} />
    </>
  )
}

// ---------- chrome: top bar, toolbar, inspector, zoom ----------

const glass = 'bg-[var(--sheet)] shadow-[var(--shadow-lift)] backdrop-blur-2xl'

function TopBar({
  note,
  isOwner,
  canEdit,
  save,
  uploading,
  owner,
  onClose,
  onNote,
}: {
  note: Note
  isOwner: boolean
  canEdit: boolean
  save: 'saved' | 'saving' | 'error'
  uploading: number
  owner?: Member
  onClose: () => void
  onNote: (n: Note) => void
}) {
  const [title, setTitle] = useState(note.title)
  const [shareOpen, setShareOpen] = useState(false)
  useEffect(() => setTitle(note.title), [note.title])
  const commitTitle = () => {
    const t = title.trim().slice(0, 120) || 'Untitled'
    setTitle(t)
    if (t === note.title) return
    onNote({ ...note, title: t })
    updateNote(note.id, { title: t }).catch(() => toast('Couldn’t rename'))
  }
  const status = uploading ? 'Adding image…' : save === 'saving' ? 'Saving…' : save === 'error' ? 'Not saved. Retrying…' : 'Saved'

  return (
    <div data-canvas-ui className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 px-3 pt-[max(12px,env(safe-area-inset-top))] md:px-5 md:pt-4">
      <div className={clsx('pointer-events-auto flex min-w-0 items-center gap-1 rounded-full py-1 pr-4 pl-1', glass)}>
        <button type="button" onClick={onClose} aria-label="Back to Notes" title="Back to Notes" className="grid size-9 shrink-0 place-items-center rounded-full text-accent transition-colors hover:bg-control-hover active:scale-95">
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M10 3.5 5.5 8l4.5 4.5" />
          </svg>
        </button>
        <div className="min-w-0">
          {isOwner ? (
            <input
              aria-label="Canvas name"
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur()
              }}
              className="w-[min(46vw,320px)] truncate bg-transparent text-[15px] font-semibold outline-none"
            />
          ) : (
            <p className="max-w-[46vw] truncate text-[15px] font-semibold">{note.title}</p>
          )}
          <p className="truncate text-[11px] text-ink-3" aria-live="polite">
            {isOwner ? status : `${owner?.name ?? 'A teammate'}’s canvas · ${canEdit ? status : 'View only'}`}
          </p>
        </div>
      </div>

      <div className="pointer-events-auto relative">
        {isOwner ? (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={shareOpen}
            onClick={() => setShareOpen((o) => !o)}
            className={clsx('flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-medium transition-transform active:scale-[0.97]', note.sharing === 'private' ? clsx(glass, 'text-ink') : 'bg-accent text-white shadow-[var(--shadow-lift)]')}
          >
            <ShareIcon />
            {note.sharing === 'private' ? 'Share' : 'Shared'}
          </button>
        ) : (
          owner && (
            <span className={clsx('flex h-11 items-center gap-2 rounded-full pr-4 pl-1.5 text-[13px] text-ink-2', glass)}>
              <Avatar member={owner} size={32} />
              {note.sharing === 'edit' ? 'Editing together' : 'View only'}
            </span>
          )
        )}
        <AnimatePresence>{shareOpen && <SharePanel note={note} onNote={onNote} onClose={() => setShareOpen(false)} />}</AnimatePresence>
      </div>
    </div>
  )
}

const ShareIcon = () => (
  <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M8 10V2.5M5 5.2 8 2.3l3 2.9M4.5 7.5H4a1.5 1.5 0 0 0-1.5 1.5v4A1.5 1.5 0 0 0 4 14.5h8a1.5 1.5 0 0 0 1.5-1.5V9A1.5 1.5 0 0 0 12 7.5h-.5" />
  </svg>
)

const SHARING: { id: Sharing; title: string; hint: string }[] = [
  { id: 'private', title: 'Only me', hint: 'Nobody else can see it.' },
  { id: 'view', title: 'My department can view', hint: 'Teammates see it and live changes, but can’t edit.' },
  { id: 'edit', title: 'My department can edit', hint: 'Work on it together; changes appear live.' },
]

function SharePanel({ note, onNote, onClose }: { note: Note; onNote: (n: Note) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const out = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest('[aria-haspopup="dialog"]') && onClose()
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('pointerdown', out)
    addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', out)
      removeEventListener('keydown', esc)
    }
  }, [onClose])
  const choose = (sharing: Sharing) => {
    if (sharing === note.sharing) return
    const prev = note
    onNote({ ...note, sharing })
    updateNote(note.id, { sharing }).catch(() => {
      onNote(prev)
      toast('Couldn’t change sharing')
    })
  }
  return (
    <motion.div
      ref={ref}
      role="dialog"
      aria-label="Share canvas"
      initial={{ opacity: 0, scale: 0.94, y: -6, filter: 'blur(6px)' }}
      animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, scale: 0.97, y: -4, transition: { duration: 0.12 } }}
      transition={{ type: 'spring', bounce: 0.15, duration: 0.35 }}
      style={{ transformOrigin: 'top right' }}
      className={clsx('absolute top-full right-0 z-10 mt-2 w-[min(320px,calc(100vw-24px))] rounded-2xl p-1.5', glass)}
    >
      <div role="radiogroup" aria-label="Who can see this canvas">
        {SHARING.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={note.sharing === s.id}
            onClick={() => choose(s.id)}
            className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-control-hover"
          >
            <span className={clsx('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-[1.5px]', note.sharing === s.id ? 'border-accent bg-accent' : 'border-ink-3')}>
              {note.sharing === s.id && <span className="size-2 rounded-full bg-white" />}
            </span>
            <span>
              <span className="block text-[14px] font-medium">{s.title}</span>
              <span className="block text-[12px] text-ink-3">{s.hint}</span>
            </span>
          </button>
        ))}
      </div>
      {note.sharing !== 'private' && (
        <button
          type="button"
          onClick={async () => toast((await copyText(`${location.origin}${location.pathname}?note=${note.id}`)) ? 'Link copied' : 'Couldn’t copy')}
          className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-control py-2.5 text-[14px] font-medium hover:bg-control-hover"
        >
          Copy link
        </button>
      )}
    </motion.div>
  )
}

function Toolbar({
  tool,
  canEdit,
  onTool,
  onImage,
  ink,
  onInk,
  stickyColor,
  onStickyColor,
  penSize,
  onPenSize,
  shapeKind,
  onShapeKind,
}: {
  tool: Tool
  canEdit: boolean
  onTool: (t: Tool) => void
  onImage: () => void
  ink: InkColor
  onInk: (c: InkColor) => void
  stickyColor: StickyColor
  onStickyColor: (c: StickyColor) => void
  penSize: number
  onPenSize: (n: number) => void
  shapeKind: ShapeKind
  onShapeKind: (s: ShapeKind) => void
}) {
  const tools = canEdit ? TOOLS : TOOLS.filter((t) => t.id === 'select' || t.id === 'hand')
  const showInk = tool === 'pen' || tool === 'text' || tool === 'shape' || tool === 'arrow'
  return (
    <div data-canvas-ui className="pointer-events-none absolute inset-x-0 bottom-[max(16px,env(safe-area-inset-bottom))] flex flex-col items-center gap-2 px-3">
      <AnimatePresence mode="popLayout">
        {(showInk || tool === 'sticky') && (
          <motion.div
            key={tool === 'sticky' ? 'sticky' : 'ink'}
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97, transition: { duration: 0.12 } }}
            transition={{ type: 'spring', bounce: 0.2, duration: 0.35 }}
            className={clsx('pointer-events-auto flex items-center gap-1.5 rounded-full px-2.5 py-1.5', glass)}
          >
            {tool === 'sticky'
              ? STICKY_ORDER.map((c) => <Swatch key={c} color={STICKY[c]} active={stickyColor === c} label={`${c} note`} onClick={() => onStickyColor(c)} />)
              : INK_ORDER.map((c) => <Swatch key={c} color={INK[c]} active={ink === c} label={c === 'ink' ? 'black' : c} onClick={() => onInk(c)} />)}
            {tool === 'pen' && (
              <>
                <span className="mx-1 h-5 w-px bg-[var(--line)]" />
                {[2.5, 4, 8].map((s) => (
                  <button key={s} type="button" aria-label={`Pen size ${s}`} aria-pressed={penSize === s} onClick={() => onPenSize(s)} className={clsx('grid size-8 place-items-center rounded-full', penSize === s ? 'bg-control-hover' : 'hover:bg-control')}>
                    <span className="rounded-full bg-ink" style={{ width: s + 2, height: s + 2 }} />
                  </button>
                ))}
              </>
            )}
            {tool === 'shape' && (
              <>
                <span className="mx-1 h-5 w-px bg-[var(--line)]" />
                {(['rect', 'ellipse', 'diamond'] as ShapeKind[]).map((s) => (
                  <button key={s} type="button" aria-label={s === 'rect' ? 'Rectangle' : s === 'ellipse' ? 'Circle' : 'Diamond'} aria-pressed={shapeKind === s} onClick={() => onShapeKind(s)} className={clsx('grid size-8 place-items-center rounded-full', shapeKind === s ? 'bg-control-hover' : 'hover:bg-control')}>
                    <ShapeGlyph shape={s} />
                  </button>
                ))}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', bounce: 0.25, duration: 0.5, delay: 0.1 }}
        role="toolbar"
        aria-label="Canvas tools"
        className={clsx('pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full p-1.5', glass)}
      >
        {tools.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-label={t.label}
            aria-pressed={tool === t.id}
            title={`${t.label} (${t.key})`}
            onClick={() => onTool(t.id)}
            className={clsx('relative grid size-10 shrink-0 place-items-center rounded-full transition-colors md:size-11', tool === t.id ? 'text-white' : 'text-ink-2 hover:text-ink')}
          >
            {tool === t.id && <motion.span layoutId="canvas-tool" className="absolute inset-0 rounded-full bg-accent" transition={{ type: 'spring', bounce: 0.2, duration: 0.35 }} />}
            <motion.svg whileTap={{ scale: 0.85 }} viewBox="0 0 20 20" className="relative z-10 size-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              {t.icon}
            </motion.svg>
          </button>
        ))}
        {canEdit && (
          <>
            <span className="mx-1 h-6 w-px shrink-0 bg-[var(--line)]" />
            <button type="button" aria-label="Add image" title="Add image (I)" onClick={onImage} className="grid size-10 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:text-ink md:size-11">
              <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
                <rect x="2.5" y="3.5" width="15" height="13" rx="2.5" />
                <circle cx="7" cy="8" r="1.6" />
                <path d="m2.8 14.5 4.5-4 3.4 3 2.3-2 4.2 3.6" strokeLinecap="round" />
              </svg>
            </button>
          </>
        )}
      </motion.div>
    </div>
  )
}

function ShapeGlyph({ shape }: { shape: ShapeKind }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      {shape === 'rect' ? <rect x="2" y="3" width="12" height="10" rx="2.5" /> : shape === 'ellipse' ? <circle cx="8" cy="8" r="5.5" /> : <path d="M8 2 14 8 8 14 2 8z" strokeLinejoin="round" />}
    </svg>
  )
}

function Swatch({ color, active, label, onClick }: { color: string; active: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} aria-pressed={active} onClick={onClick} className="grid size-8 place-items-center rounded-full">
      <motion.span
        animate={{ scale: active ? 1 : 0.78 }}
        transition={{ type: 'spring', bounce: 0.45, duration: 0.35 }}
        className="size-6 rounded-full shadow-[inset_0_0_0_1px_rgba(0,0,0,0.12)]"
        style={{ background: color, boxShadow: active ? `0 0 0 2px var(--sheet), 0 0 0 4px ${color === 'var(--ink)' ? 'var(--ink-3)' : color}` : undefined }}
      />
    </button>
  )
}

type TableOp = 'row+' | 'row-' | 'col+' | 'col-'

/** What a colour can be applied to for this selection. */
function colorTargets(items: NoteItem[], cells: boolean): ColorTarget[] {
  if (cells) return ['text', 'fill', 'border']
  const t = new Set<ColorTarget>()
  for (const i of items) {
    if (i.kind === 'text') t.add('text')
    if (i.kind === 'sticky') (t.add('fill'), t.add('text'))
    if (i.kind === 'shape') (t.add('text'), t.add('fill'), t.add('border'))
    if (i.kind === 'pen' || i.kind === 'arrow') t.add('border')
    if (i.kind === 'table') (t.add('text'), t.add('fill'), t.add('border'))
  }
  return (['text', 'fill', 'border'] as ColorTarget[]).filter((x) => t.has(x))
}

/** The colour currently used for a target, to mark its swatch. */
function currentColor(i: NoteItem | undefined, target: ColorTarget, cellKey?: string): string | undefined {
  if (!i) return
  if (i.kind === 'table') return i.data.cells?.[cellKey ?? '0,0']?.[target] ?? (target === 'fill' ? 'none' : 'ink')
  if (target === 'text') return i.kind === 'text' ? (i.data.color ?? 'ink') : (i.data.textColor ?? 'ink')
  if (target === 'fill') return i.kind === 'sticky' ? (i.data.color ?? 'yellow') : (i.data.fillColor ?? (i.data.fill ? 'tint' : 'none'))
  return i.data.color ?? 'ink'
}

const TARGET_LABEL: Record<ColorTarget, string> = { text: 'Text', fill: 'Fill', border: 'Border' }

const LIST_BUTTONS: [ListStyle, string, ReactNode][] = [
  [
    'bullet',
    'Bulleted list',
    <svg key="b" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <circle cx="3" cy="4.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="3" cy="8" r="1" fill="currentColor" stroke="none" />
      <circle cx="3" cy="11.5" r="1" fill="currentColor" stroke="none" />
      <path d="M6 4.5h8M6 8h8M6 11.5h8" />
    </svg>,
  ],
  [
    'number',
    'Numbered list',
    <svg key="n" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <text x="1" y="6.2" fontSize="5" fill="currentColor" stroke="none" fontWeight="700">1</text>
      <text x="1" y="13" fontSize="5" fill="currentColor" stroke="none" fontWeight="700">2</text>
      <path d="M6 4.5h8M6 11.5h8" />
    </svg>,
  ],
  [
    'none',
    'No list',
    <svg key="x" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M3 4.5h10M3 8h10M3 11.5h6" />
      <path d="m11 10 3 3m0-3-3 3" />
    </svg>,
  ],
]

/** Floating options for what's selected, just above it (or below when there's no room). */
function Inspector({
  items,
  anchor,
  cells,
  onColor,
  onSize,
  onList,
  onFont,
  onFlag,
  onShape,
  onStroke,
  onTable,
  onFront,
  onDuplicate,
  onDelete,
}: {
  items: NoteItem[]
  anchor: Box
  /** Picked table cells: colours go to just those */
  cells: CellRange | null
  onColor: (target: ColorTarget, color: InkColor | StickyColor | 'none') => void
  onSize: (s: TextSize) => void
  onList: (l: ListStyle) => void
  onFont: (f: FontKind) => void
  onFlag: (f: Flag) => void
  onShape: (s: ShapeKind) => void
  onStroke: (s: number) => void
  onTable: (op: TableOp) => void
  onFront: () => void
  onDuplicate: () => void
  onDelete: () => void
}) {
  const kinds = new Set(items.map((i) => i.kind))
  const first = items[0]
  const targets = colorTargets(items, !!cells)
  // Start on what you'd most likely change: paper for stickies and cells, line for shapes and pens.
  const preferred: ColorTarget | undefined =
    cells || kinds.has('sticky') || kinds.has('table') ? 'fill' : kinds.has('shape') || kinds.has('pen') || kinds.has('arrow') ? 'border' : targets[0]
  const [target, setTarget] = useState<ColorTarget | undefined>(preferred)
  const key = targets.join() + (cells ? 'cells' : '')
  useEffect(() => setTarget(preferred), [key])
  const t = target && targets.includes(target) ? target : targets[0]
  const cellKey = cells ? `${Math.min(cells.a[0], cells.b[0])},${Math.min(cells.a[1], cells.b[1])}` : undefined
  // Show the colour of the first selected thing that actually has this (a text box has no border).
  const owner = t ? (items.find((i) => colorTargets([i], false).includes(t)) ?? first) : first
  const now = t ? currentColor(owner, t, cellKey) : undefined
  const textItem = items.find((i) => i.kind === 'text' || i.kind === 'sticky' || i.kind === 'shape')
  const fontNow: FontKind = (items.find((i) => ['text', 'sticky', 'shape', 'table'].includes(i.kind))?.data.font as FontKind) ?? 'sans'
  const flagsNow = textItem ? (['b', 'i', 'u'] as Flag[]).filter((f) => allHave(textItem.data.text ?? '', textItem.data.marks, f)) : []
  const listNow = listStyleOf(items.find((i) => i.kind === 'text' || i.kind === 'sticky' || i.kind === 'shape')?.data.text ?? '')
  const stickyOnly = t === 'fill' && items.every((i) => i.kind === 'sticky') && !cells

  const W = Math.min(innerWidth - 24, 900)
  const above = anchor.y > 130
  const left = Math.max(12, Math.min(innerWidth - W - 12, anchor.x + anchor.w / 2 - W / 2))
  const top = above ? anchor.y - 64 : anchor.y + anchor.h + 16
  const btn = 'grid size-8 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-control-hover hover:text-ink active:scale-90'
  return (
    <motion.div
      data-canvas-ui
      initial={{ opacity: 0, scale: 0.92, y: above ? 6 : -6, filter: 'blur(6px)' }}
      animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.1 } }}
      transition={{ type: 'spring', bounce: 0.25, duration: 0.35 }}
      style={{ left, top, width: W, transformOrigin: above ? 'bottom center' : 'top center' }}
      className="pointer-events-none absolute z-10 flex justify-center"
    >
      <div role="toolbar" aria-label={cells ? 'Cell options' : 'Selection options'} className={clsx('pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full px-1.5 py-1', glass)}>
        {targets.length > 1 && (
          <div role="radiogroup" aria-label="Colour of" className="mr-1 flex h-8 shrink-0 rounded-full bg-control p-0.5">
            {targets.map((x) => (
              <button
                key={x}
                type="button"
                role="radio"
                aria-checked={t === x}
                onClick={() => setTarget(x)}
                className={clsx('relative rounded-full px-2.5 text-[12px] font-medium transition-colors', t === x ? 'text-ink' : 'text-ink-2 hover:text-ink')}
              >
                {t === x && <motion.span layoutId="color-target" className="absolute inset-0 rounded-full bg-[var(--card)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]" transition={{ type: 'spring', bounce: 0.2, duration: 0.3 }} />}
                <span className="relative z-10">{TARGET_LABEL[x]}</span>
              </button>
            ))}
          </div>
        )}
        {t &&
          (t === 'fill' ? (
            <>
              {!stickyOnly && <NoneSwatch active={now === 'none'} onClick={() => onColor('fill', 'none')} />}
              {STICKY_ORDER.map((c) => (
                <Swatch key={c} color={STICKY[c]} active={now === c} label={`${c} fill`} onClick={() => onColor('fill', c)} />
              ))}
            </>
          ) : (
            INK_ORDER.map((c) => <Swatch key={c} color={INK[c]} active={now === c} label={`${c === 'ink' ? 'black' : c} ${t}`} onClick={() => onColor(t, c)} />)
          ))}
        {kinds.has('text') && !cells && (
          <>
            <Divider />
            {(['s', 'm', 'l', 'xl'] as TextSize[]).map((s) => (
              <button key={s} type="button" aria-label={`Text size ${s.toUpperCase()}`} aria-pressed={first.data.size === s} onClick={() => onSize(s)} className={clsx(btn, 'w-9 text-[12px] font-semibold', first.data.size === s && 'bg-control-hover text-ink')}>
                {s.toUpperCase()}
              </button>
            ))}
          </>
        )}
        {!cells && (kinds.has('text') || kinds.has('sticky') || kinds.has('shape') || kinds.has('table')) && (
          <>
            <Divider />
            <div role="radiogroup" aria-label="Font" className="flex h-8 shrink-0 rounded-full bg-control p-0.5">
              {(['sans', 'serif', 'mono'] as FontKind[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={fontNow === f}
                  aria-label={f === 'sans' ? 'Sans serif' : f === 'serif' ? 'Serif' : 'Monospace'}
                  title={f === 'sans' ? 'Sans serif' : f === 'serif' ? 'Serif' : 'Monospace'}
                  onClick={() => onFont(f)}
                  className={clsx('relative rounded-full px-2.5 text-[13px] transition-colors', fontNow === f ? 'text-ink' : 'text-ink-2 hover:text-ink')}
                >
                  {fontNow === f && <motion.span layoutId="font-pill" className="absolute inset-0 rounded-full bg-[var(--card)] shadow-[0_1px_2px_rgba(0,0,0,0.12)]" transition={{ type: 'spring', bounce: 0.2, duration: 0.3 }} />}
                  <span className="relative z-10" style={{ fontFamily: FONT_STACK[f] }}>
                    {f === 'mono' ? '{ }' : 'Aa'}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        {!cells && (kinds.has('text') || kinds.has('sticky') || kinds.has('shape')) && (
          <>
            {(
              [
                ['b', 'Bold (⌘B)', <span key="b" className="text-[14px] font-bold">B</span>],
                ['i', 'Italic (⌘I)', <span key="i" className="font-serif text-[15px] italic">I</span>],
                ['u', 'Underline (⌘U)', <span key="u" className="text-[14px] underline underline-offset-2">U</span>],
              ] as [Flag, string, ReactNode][]
            ).map(([f, label, glyph]) => (
              <button key={f} type="button" aria-label={label} aria-pressed={flagsNow.includes(f)} title={label} onClick={() => onFlag(f)} className={clsx(btn, flagsNow.includes(f) && 'bg-control-hover text-ink')}>
                {glyph}
              </button>
            ))}
            <Divider />
            {LIST_BUTTONS.map(([style, label, icon]) => {
              const on = listNow === style
              return (
                <button
                  key={style}
                  type="button"
                  aria-label={label}
                  aria-pressed={on}
                  title={label}
                  onClick={() => onList(on && style !== 'none' ? 'none' : style)}
                  className={clsx(btn, on && style !== 'none' && 'bg-control-hover text-ink')}
                >
                  {icon}
                </button>
              )
            })}
          </>
        )}
        {kinds.has('shape') && (
          <>
            <Divider />
            {(['rect', 'ellipse', 'diamond'] as ShapeKind[]).map((s) => (
              <button key={s} type="button" aria-label={s} aria-pressed={first.data.shape === s} onClick={() => onShape(s)} className={clsx(btn, first.data.shape === s && 'bg-control-hover text-ink')}>
                <ShapeGlyph shape={s} />
              </button>
            ))}
          </>
        )}
        {kinds.has('pen') && (
          <>
            <Divider />
            {[2.5, 4, 8].map((s) => (
              <button key={s} type="button" aria-label={`Stroke ${s}`} onClick={() => onStroke(s)} className={clsx(btn, first.data.stroke === s && 'bg-control-hover')}>
                <span className="rounded-full bg-ink" style={{ width: s + 2, height: s + 2 }} />
              </button>
            ))}
          </>
        )}
        {items.length === 1 && first.kind === 'table' && !cells && (
          <>
            <Divider />
            {(
              [
                ['row+', '+ Row'],
                ['col+', '+ Column'],
                ['row-', '− Row'],
                ['col-', '− Column'],
              ] as [TableOp, string][]
            ).map(([op, label]) => (
              <button key={op} type="button" onClick={() => onTable(op)} className="h-8 shrink-0 rounded-full px-2.5 text-[12px] font-medium whitespace-nowrap text-ink-2 hover:bg-control-hover hover:text-ink">
                {label}
              </button>
            ))}
          </>
        )}
        {!cells && (
          <>
            <Divider />
            <button type="button" aria-label="Bring to front" title="Bring to front" onClick={onFront} className={btn}>
              <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
                <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="currentColor" fillOpacity={0.25} />
                <path d="M10.5 3.5V3A.5.5 0 0 0 10 2.5H3A.5.5 0 0 0 2.5 3v7a.5.5 0 0 0 .5.5h.5" />
              </svg>
            </button>
            <button type="button" aria-label="Duplicate" title="Duplicate (⌘D)" onClick={onDuplicate} className={btn}>
              <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                <rect x="5" y="5" width="8.5" height="8.5" rx="2" />
                <path d="M11 3.2A1.5 1.5 0 0 0 9.6 2.5H4A1.5 1.5 0 0 0 2.5 4v5.6A1.5 1.5 0 0 0 3.2 11" />
              </svg>
            </button>
          </>
        )}
        <button type="button" aria-label={cells ? 'Clear cells' : 'Delete'} title={cells ? 'Clear cells (⌫)' : 'Delete (⌫)'} onClick={onDelete} className={clsx(btn, 'hover:text-[var(--p-high)]')}>
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
            <path d="M3 4.5h10M6.5 4.5V3a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 .5.5v1.5M4.5 4.5l.6 8.5a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.5" />
          </svg>
        </button>
      </div>
    </motion.div>
  )
}

/** "No fill" swatch: white with a red slash */
function NoneSwatch({ active, onClick }: { active: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label="No fill" aria-pressed={active} onClick={onClick} className="grid size-8 place-items-center rounded-full">
      <motion.span
        animate={{ scale: active ? 1 : 0.78 }}
        transition={{ type: 'spring', bounce: 0.45, duration: 0.35 }}
        className="relative size-6 overflow-hidden rounded-full bg-white shadow-[inset_0_0_0_1px_rgba(0,0,0,0.15)]"
        style={{ boxShadow: active ? '0 0 0 2px var(--sheet), 0 0 0 4px var(--ink-3)' : undefined }}
      >
        <span className="absolute top-1/2 left-1/2 h-[1.5px] w-[130%] -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-[#ff3b30]" />
      </motion.span>
    </button>
  )
}

const Divider = () => <span className="mx-1 h-5 w-px shrink-0 bg-[var(--line)]" />

function ZoomControls({ z, onIn, onOut, onFit }: { z: number; onIn: () => void; onOut: () => void; onFit: () => void }) {
  const b = 'grid size-9 place-items-center rounded-full text-ink-2 transition-colors hover:bg-control-hover hover:text-ink active:scale-90'
  return (
    <div data-canvas-ui className={clsx('absolute bottom-[max(16px,env(safe-area-inset-bottom))] left-3 hidden items-center gap-0.5 rounded-full p-1 md:left-5 md:flex', glass)}>
      <button type="button" aria-label="Zoom out" title="Zoom out (⌘−)" onClick={onOut} className={b}>
        <svg viewBox="0 0 16 16" className="size-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <path d="M3.5 8h9" />
        </svg>
      </button>
      <button type="button" onClick={onFit} title="Zoom to fit (⇧1)" className="h-9 min-w-14 rounded-full px-2 text-[13px] font-medium text-ink-2 tabular-nums hover:bg-control-hover hover:text-ink">
        {Math.round(z * 100)}%
      </button>
      <button type="button" aria-label="Zoom in" title="Zoom in (⌘+)" onClick={onIn} className={b}>
        <svg viewBox="0 0 16 16" className="size-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          <path d="M8 3.5v9M3.5 8h9" />
        </svg>
      </button>
    </div>
  )
}

