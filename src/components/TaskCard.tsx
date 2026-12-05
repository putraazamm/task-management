import { memo, type KeyboardEvent } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { motion } from 'motion/react'
import clsx from 'clsx'
import type { Priority, Tag, Task } from '../types'
import { formatDue, isOverdue } from '../lib/format'
import { justDragged, useBoardCtx } from '../lib/boardContext'
import { useAccount } from '../lib/account'

export const PRIORITY_LABEL: Record<Priority, string> = { high: 'High', medium: 'Medium', low: 'Low' }
export const PRIORITY_COLOR: Record<Priority, string> = {
  high: 'var(--p-high)',
  medium: 'var(--p-medium)',
  low: 'var(--p-low)',
}

export function TagChip({ tag, size = 'sm' }: { tag: Tag; size?: 'sm' | 'md' }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full font-medium whitespace-nowrap',
        size === 'sm' ? 'px-2 py-[1px] text-[10px]' : 'px-3 py-1 text-xs',
      )}
      style={{
        background: `var(--tag-${tag.color})`,
        color: `var(--tag-${tag.color}-ink)`,
        boxShadow: `inset 0 0 0 0.5px var(--tag-${tag.color}-ink)`,
      }}
    >
      {tag.label}
    </span>
  )
}

export const PaperclipIcon = ({ className = 'size-3' }: { className?: string }) => (
  <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
    <path d="M13 7.5 8 12.5a3.2 3.2 0 0 1-4.5-4.5l5.3-5.3a2.1 2.1 0 0 1 3 3L6.5 11a1.1 1.1 0 0 1-1.5-1.5L9.8 4.7" />
  </svg>
)

export const LinkIcon = ({ className = 'size-3' }: { className?: string }) => (
  <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5l-1 1M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1-1" />
  </svg>
)

export const SubtaskIcon = ({ className = 'size-3' }: { className?: string }) => (
  <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 2.5v7a2 2 0 0 0 2 2h6M9.5 9l2.5 2.5L9.5 14" />
  </svg>
)

/** Pure presentational card — used in the list and in the drag overlay. */
export function TaskCardView({ task, carried }: { task: Task; carried?: boolean }) {
  const { subtasks } = useBoardCtx()
  const { memberName } = useAccount()
  const overdue = task.dueAt ? isOverdue(task.dueAt) && !task.completedAt : false
  const sub = subtasks.get(task.id)
  const files = task.attachments?.length ?? 0

  return (
    <div className="relative rounded-2xl bg-card px-4 pt-3 pb-2.5 shadow-[var(--shadow-card)]">
      <span
        aria-hidden
        className="absolute top-3.5 left-2 h-3.5 w-[3px] rounded-full"
        style={{ background: PRIORITY_COLOR[task.priority] }}
      />
      {carried && (
        <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-control px-2 py-px text-[10px] font-medium text-ink-2">
          <svg viewBox="0 0 16 16" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M2.5 8a5.5 5.5 0 0 1 9.6-3.6M13.5 8a5.5 5.5 0 0 1-9.6 3.6M12.5 1.5v3h-3M3.5 14.5v-3h3" />
          </svg>
          Carried over
        </span>
      )}
      <h3 className="pr-6 text-[14px] leading-snug font-medium text-ink">{task.title}</h3>
      <div className="mt-0.5 space-y-px text-[11.5px] leading-snug text-ink-2">
        {task.dueAt && (
          <p className={clsx(overdue && 'text-[var(--p-high)]')}>Due: {formatDue(task.dueAt)}</p>
        )}
        <p>
          Assignee: {memberName(task.assigneeId)} <span className="text-ink-3">|</span> Assigner:{' '}
          {memberName(task.assignerId, 'Former teammate')}
        </p>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {task.tags.map((t) => (
            <TagChip key={t.label} tag={t} />
          ))}
          {sub && (
            <span className="flex items-center gap-0.5 text-[11px] text-ink-3 tabular-nums" title="Subtasks done">
              <SubtaskIcon /> {sub.done}/{sub.total}
            </span>
          )}
          {files > 0 && (
            <span className="flex items-center gap-0.5 text-[11px] text-ink-3 tabular-nums" title="Attachments">
              <PaperclipIcon /> {files}
            </span>
          )}
        </div>
        <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-ink-2">
          <span className="size-2.5 rounded-full" style={{ background: PRIORITY_COLOR[task.priority] }} />
          {PRIORITY_LABEL[task.priority]}
        </span>
      </div>
    </div>
  )
}

/** Draggable card in a column. Tap/click (or Enter) opens the task. */
export const SortableTaskCard = memo(function SortableTaskCard({
  task,
  index,
  carried,
}: {
  task: Task
  index: number
  carried: boolean
}) {
  const { openTask, canMove, selected, toggleSelect } = useBoardCtx()
  const locked = !canMove(task)
  const isSelected = selected.has(task.id)
  const selecting = selected.size > 0
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: 'task' },
    disabled: locked,
  })

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    listeners?.onKeyDown?.(e)
    if (e.key === 'Enter' && !isDragging && !e.defaultPrevented) {
      // Stop the same keypress from activating a button inside the window that opens.
      e.preventDefault()
      openTask(task.id)
    }
  }

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className="no-callout touch-manipulation outline-none focus-visible:rounded-2xl focus-visible:ring-2 focus-visible:ring-accent"
      data-task-id={task.id}
      {...attributes}
      {...listeners}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        if (justDragged()) return
        // Shift / ⌘ / Ctrl + click picks the card; while picking, a plain click does too.
        if (!locked && (e.shiftKey || e.metaKey || e.ctrlKey || selecting)) {
          e.preventDefault()
          toggleSelect(task.id)
        } else openTask(task.id)
      }}
      // Locked cards can't be dragged but still open, so don't announce them as disabled.
      aria-disabled={false}
      aria-roledescription={locked ? 'Task' : 'Draggable task'}
      aria-label={`${task.title}${isSelected ? ', selected' : ''}. Press Enter to open${locked ? '' : ', Space to move'}.`}
    >
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{
          type: 'spring',
          stiffness: 380,
          damping: 30,
          delay: Math.min(index, 8) * 0.035,
        }}
        className={clsx('group/card relative cursor-pointer', !locked && 'active:cursor-grabbing')}
      >
        <div
          className={clsx(
            'relative transition-[opacity,transform] duration-200 active:scale-[0.985]',
            isDragging && 'opacity-0',
          )}
        >
          <TaskCardView task={task} carried={carried} />
          {/* Selected: accent outline around the card */}
          <span
            aria-hidden
            className={clsx(
              'pointer-events-none absolute inset-0 rounded-2xl shadow-[inset_0_0_0_2px_var(--accent)] transition-opacity duration-150',
              isSelected ? 'opacity-100' : 'opacity-0',
            )}
          />
        </div>
        {!locked && !isDragging && (
          <SelectBox
            checked={isSelected}
            // Always visible while picking and on touch screens; on hover otherwise.
            visible={selecting}
            label={task.title}
            onToggle={() => toggleSelect(task.id)}
          />
        )}
        {/* Soft placeholder left behind where the card will land */}
        {isDragging && <div aria-hidden className="absolute inset-0 rounded-2xl bg-card-ghost" />}
      </motion.div>
    </div>
  )
})

/** Round tick box in the card's top-right corner. Doesn't start a drag or open the card. */
function SelectBox({ checked, visible, label, onToggle }: { checked: boolean; visible: boolean; label: string; onToggle: () => void }) {
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={`Select ${label}`}
      onMouseDown={stop}
      onTouchStart={stop}
      onPointerDown={stop}
      onKeyDown={stop}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      className={clsx(
        'absolute top-2 right-2 grid size-7 place-items-center rounded-full transition-opacity duration-150 outline-none',
        checked || visible ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
      )}
    >
      <motion.span
        animate={{ scale: checked ? [0.8, 1.12, 1] : 1 }}
        transition={{ duration: 0.25 }}
        className={clsx(
          'grid size-[18px] place-items-center rounded-full transition-colors duration-150',
          checked ? 'bg-accent text-white' : 'bg-card text-transparent shadow-[inset_0_0_0_1.5px_var(--ink-3)] hover:shadow-[inset_0_0_0_1.5px_var(--accent)]',
        )}
      >
        <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3.5 8.5l3 3 6-7" />
        </svg>
      </motion.span>
    </button>
  )
}
