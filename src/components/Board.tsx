import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DropAnimation,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { getEventCoordinates } from '@dnd-kit/utilities'
import clsx from 'clsx'
import { COLUMNS, isColumnId, type Board as BoardData, type ColumnId, type Task } from '../types'
import { Column } from './Column'
import { ColumnTabs } from './ColumnTabs'
import { TaskCardView } from './TaskCard'
import { useMediaQuery } from '../lib/useMediaQuery'
import { markDragEnd, useBoardCtx } from '../lib/boardContext'
import { withCompletion } from '../lib/boardOps'

/** How close (px) to the screen edge the finger must be to page to the next column. */
const EDGE = 40

interface Props {
  /** Full board (all tasks) */
  board: BoardData
  /** What's shown for the selected day/week/month */
  visible: BoardData
  setBoard: Dispatch<SetStateAction<BoardData>>
  /** id of the card being dragged (kept visible even if the filter would hide it), or null */
  onDraggingChange: (activeId: string | null) => void
  /** Imperative handle so the app can bring a column into view (e.g. after creating a task). */
  scrollToColumnRef: React.RefObject<((id: ColumnId) => void) | null>
  /** Card(s) dropped into Done from another column (time to celebrate) */
  onMovedToDone?: (taskIds: string[]) => void
}

const dropAnimation: DropAnimation = {
  duration: 260,
  easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
  sideEffects({ active, dragOverlay }) {
    // Let the lifted card settle (scale/tilt/shadow back to rest) while it flies home.
    dragOverlay.node.querySelector<HTMLElement>('.lift')?.setAttribute('data-dropping', '')
    // Keep the real card hidden until the flying copy lands on it, then swap in one frame.
    // (Otherwise both show for a moment: the card fading in while the copy is still arriving.)
    const node = active.node
    const prev = node.style.opacity
    node.style.opacity = '0'
    return () => {
      node.style.opacity = prev
    }
  },
}

const findColumn = (board: BoardData, id: UniqueIdentifier): ColumnId | undefined => {
  if (isColumnId(id)) return id
  return COLUMNS.find((c) => board[c.id].some((t) => t.id === id))?.id
}

export function Board({ board, visible, setBoard, onDraggingChange, scrollToColumnRef, onMovedToDone }: Props) {
  const [activeTask, setActiveTask] = useState<Task | null>(null)
  const { selected, canMove, clearSelection } = useBoardCtx()
  /** Other selected cards riding along with the dragged one (taken off the board meanwhile). */
  const groupRef = useRef<{ task: Task; from: ColumnId }[]>([])
  const [groupSize, setGroupSize] = useState(0)
  const [activeColumnIndex, setActiveColumnIndex] = useState(0)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const isPhone = useMediaQuery('(max-width: 767px)')
  const edgeTimer = useRef<number | null>(null)
  const edgeDir = useRef(0)
  const pageIndex = useRef(0)

  const boardRef = useRef(board)
  boardRef.current = board
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const snapshotRef = useRef<BoardData | null>(null)
  const lastOverId = useRef<UniqueIdentifier | null>(null)
  const recentlyMovedToNewColumn = useRef(false)

  const sensors = useSensors(
    // Desktop: start dragging after a small movement, so clicks still work.
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // Phone: long-press to pick up, so normal swipes still scroll.
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    // Space picks up / drops; Enter is reserved for opening the task.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  )

  useEffect(() => {
    requestAnimationFrame(() => {
      recentlyMovedToNewColumn.current = false
    })
  }, [board])

  // iOS Safari only honours preventDefault() during a drag if a non-passive
  // touchmove listener exists; without it the page scrolls under the card.
  useEffect(() => {
    const noop = () => {}
    window.addEventListener('touchmove', noop, { passive: false })
    return () => window.removeEventListener('touchmove', noop)
  }, [])

  /**
   * Prefer the card under the pointer; in a column's empty space, snap to the
   * nearest card in that column; for an empty column, target the column itself.
   */
  const collisionDetection: CollisionDetection = useCallback((args) => {
    if (recentlyMovedToNewColumn.current && lastOverId.current) {
      return [{ id: lastOverId.current }]
    }
    const hits = pointerWithin(args)
    const pool = hits.length ? hits : rectIntersection(args)

    const cardHit = pool.find((h) => !isColumnId(h.id))
    if (cardHit) {
      lastOverId.current = cardHit.id
      return [cardHit]
    }

    const columnHit = pool.find((h) => isColumnId(h.id))
    if (columnHit) {
      const colTasks = visibleRef.current[columnHit.id as ColumnId]
      if (colTasks.length) {
        const ids = new Set<UniqueIdentifier>(colTasks.map((t) => t.id))
        const nearest = closestCenter({
          ...args,
          droppableContainers: args.droppableContainers.filter((c) => ids.has(c.id)),
        })
        if (nearest.length) {
          lastOverId.current = nearest[0].id
          return [nearest[0]]
        }
      }
      lastOverId.current = columnHit.id
      return [columnHit]
    }

    return lastOverId.current ? [{ id: lastOverId.current }] : []
  }, [])

  const handleDragStart = ({ active }: DragStartEvent) => {
    const col = findColumn(board, active.id)
    setActiveTask(col ? (board[col].find((t) => t.id === active.id) ?? null) : null)
    snapshotRef.current = board
    pageIndex.current = activeColumnIndex
    // Dragging one of several selected cards: the others fold into it and move together.
    const group: { task: Task; from: ColumnId }[] = []
    if (selected.has(String(active.id)) && selected.size > 1) {
      for (const c of COLUMNS) {
        for (const t of board[c.id]) {
          if (t.id !== active.id && selected.has(t.id) && canMove(t)) group.push({ task: t, from: c.id })
        }
      }
    }
    groupRef.current = group
    setGroupSize(group.length)
    if (group.length) {
      const ids = new Set(group.map((g) => g.task.id))
      setBoard((prev) => {
        const next = { ...prev }
        for (const c of COLUMNS) next[c.id] = prev[c.id].filter((t) => !ids.has(t.id))
        return next
      })
    }
    onDraggingChange(String(active.id))
    navigator.vibrate?.(8)
  }

  const handleDragOver = ({ active, over }: DragOverEvent) => {
    if (!over) return
    const from = findColumn(boardRef.current, active.id)
    const to = findColumn(boardRef.current, over.id)
    if (!from || !to || from === to) return

    setBoard((prev) => {
      const fromItems = prev[from]
      const toItems = prev[to]
      const found = fromItems.find((t) => t.id === active.id)
      if (!found) return prev
      const task = withCompletion(found, from, to)

      let index = toItems.length
      if (!isColumnId(over.id)) {
        const overIndex = toItems.findIndex((t) => t.id === over.id)
        const translated = active.rect.current.translated
        const below = translated && translated.top > over.rect.top + over.rect.height / 2
        if (overIndex >= 0) index = overIndex + (below ? 1 : 0)
      }

      return {
        ...prev,
        [from]: fromItems.filter((t) => t.id !== active.id),
        [to]: [...toItems.slice(0, index), task, ...toItems.slice(index)],
      }
    })
    recentlyMovedToNewColumn.current = true
  }

  const clearEdge = () => {
    if (edgeTimer.current) clearTimeout(edgeTimer.current)
    edgeTimer.current = null
    edgeDir.current = 0
  }

  /**
   * Phones: holding the card at the screen edge pages one column at a time
   * (like moving apps between home screens) instead of free auto-scrolling.
   */
  const handleDragMove = ({ activatorEvent, delta }: DragMoveEvent) => {
    if (!isPhone) return
    const start = getEventCoordinates(activatorEvent)
    if (!start) return
    const x = start.x + delta.x
    const dir = x < EDGE ? -1 : x > window.innerWidth - EDGE ? 1 : 0
    if (dir === edgeDir.current) return
    clearEdge()
    edgeDir.current = dir
    if (!dir) return
    const page = () => {
      const next = Math.max(0, Math.min(COLUMNS.length - 1, pageIndex.current + dir))
      if (next !== pageIndex.current) {
        pageIndex.current = next
        scrollToIndex(next)
        navigator.vibrate?.(5)
      }
      edgeTimer.current = window.setTimeout(page, 750)
    }
    edgeTimer.current = window.setTimeout(page, 300)
  }

  const finish = () => {
    clearEdge()
    markDragEnd()
    setActiveTask(null)
    snapshotRef.current = null
    groupRef.current = []
    setGroupSize(0)
    lastOverId.current = null
    onDraggingChange(null)
  }

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    const col = findColumn(board, active.id)
    const group = groupRef.current
    const reorder = col && over && findColumn(board, over.id) === col ? over.id : null
    if (col && (reorder !== null || group.length)) {
      setBoard((prev) => {
        let items = prev[col]
        if (reorder !== null) {
          // Indices are in the full list (hidden tasks from other periods included).
          const from = items.findIndex((t) => t.id === active.id)
          const to = isColumnId(reorder) ? items.length - 1 : items.findIndex((t) => t.id === reorder)
          if (from !== to && to >= 0) items = arrayMove(items, from, to)
        }
        if (group.length) {
          // The rest of the selection lands right below the dragged card, in their old order.
          const at = items.findIndex((t) => t.id === active.id) + 1
          const moved = group.map((g) => withCompletion(g.task, g.from, col))
          items = [...items.slice(0, at), ...moved, ...items.slice(at)]
        }
        return { ...prev, [col]: items }
      })
    }
    // Entered Done from another column → celebrate (cards already in Done don't count).
    const before = snapshotRef.current
    if (col === 'done' && before) {
      const ids = [String(active.id), ...group.map((g) => g.task.id)].filter((id) => findColumn(before, id) !== 'done')
      if (ids.length) onMovedToDone?.(ids)
    }
    if (group.length) clearSelection()
    finish()
  }

  const handleDragCancel = () => {
    if (snapshotRef.current) setBoard(snapshotRef.current)
    finish()
  }

  // ----- Phone: one column per screen -----
  const columnStride = () => {
    const el = scrollerRef.current
    const first = el?.querySelector<HTMLElement>('[data-column]')
    if (!el || !first) return 0
    return first.offsetWidth + parseFloat(getComputedStyle(el).columnGap || '0')
  }

  const onScroll = () => {
    const el = scrollerRef.current
    const stride = columnStride()
    if (!el || !stride) return
    const i = Math.round(el.scrollLeft / stride)
    setActiveColumnIndex(Math.max(0, Math.min(COLUMNS.length - 1, i)))
  }

  const scrollToIndex = useCallback((i: number) => {
    const el = scrollerRef.current
    const target = el?.querySelectorAll<HTMLElement>('[data-column]')[i]
    if (!el || !target) return
    el.scrollTo({ left: target.offsetLeft - el.offsetLeft - 16, behavior: 'smooth' })
  }, [])

  useEffect(() => {
    scrollToColumnRef.current = (id) => scrollToIndex(COLUMNS.findIndex((c) => c.id === id))
  }, [scrollToColumnRef, scrollToIndex])

  const activeColumn = activeTask ? findColumn(board, activeTask.id) : undefined

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={handleDragStart}
      onDragMove={handleDragMove}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
      autoScroll={{
        threshold: { x: 0.12, y: 0.15 },
        acceleration: 8,
        // On phones the board pages column-by-column instead (see handleDragMove).
        canScroll: (el) => !(isPhone && el === scrollerRef.current),
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="px-4 md:hidden">
          <ColumnTabs board={visible} active={activeColumnIndex} onSelect={scrollToIndex} />
        </div>
        <div
          ref={scrollerRef}
          onScroll={onScroll}
          className={clsx(
            'scroll-none flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 pb-4',
            'md:scroll-thin md:gap-5 md:px-8 lg:px-[6%]',
            // Snap only on phones and never mid-drag (it would fight auto-scroll).
            activeTask ? 'snap-none' : 'snap-x snap-mandatory md:snap-none',
          )}
          style={{ scrollPaddingInline: 16 }}
        >
          {COLUMNS.map((c) => (
            <Column
              key={c.id}
              id={c.id}
              title={c.title}
              tasks={visible[c.id]}
              isTarget={activeColumn === c.id}
            />
          ))}
        </div>
      </div>

      {createPortal(
        <DragOverlay dropAnimation={dropAnimation} zIndex={60}>
          {activeTask && (
            <div className="lift relative cursor-grabbing rounded-2xl">
              {/* Several cards: a little stack behind, with a count */}
              {groupSize > 0 && (
                <>
                  {groupSize > 1 && <div aria-hidden className="absolute inset-0 translate-x-2 translate-y-2 rotate-[2deg] rounded-2xl bg-card opacity-60 shadow-[var(--shadow-card)]" />}
                  <div aria-hidden className="absolute inset-0 translate-x-1 translate-y-1 rotate-1 rounded-2xl bg-card opacity-85 shadow-[var(--shadow-card)]" />
                </>
              )}
              <div className="relative">
                <TaskCardView task={activeTask} />
              </div>
              {groupSize > 0 && (
                <span className="absolute -top-2.5 -right-2.5 grid h-6 min-w-6 place-items-center rounded-full bg-accent px-1.5 text-[12px] font-semibold text-white tabular-nums shadow-[0_2px_8px_rgba(0,0,0,0.2)]">
                  {groupSize + 1}
                </span>
              )}
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  )
}
