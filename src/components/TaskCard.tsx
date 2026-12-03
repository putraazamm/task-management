import { memo } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { motion } from 'motion/react'
import clsx from 'clsx'
import type { Priority, Tag, Task } from '../types'
import { formatDue, isOverdue } from '../lib/format'

const PRIORITY_LABEL: Record<Priority, string> = { high: 'High', medium: 'Medium', low: 'Low' }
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

/** Pure presentational card — used in the list and in the drag overlay. */
export function TaskCardView({ task }: { task: Task }) {
  const overdue = task.dueAt ? isOverdue(task.dueAt) : false
  return (
    <div className="relative rounded-2xl bg-card px-4 pt-3 pb-2.5 shadow-[var(--shadow-card)]">
      <span
        aria-hidden
        className="absolute top-3.5 left-2 h-3.5 w-[3px] rounded-full"
        style={{ background: PRIORITY_COLOR[task.priority] }}
      />
      <h3 className="text-[14px] leading-snug font-medium text-ink">{task.title}</h3>
      <div className="mt-0.5 space-y-px text-[11.5px] leading-snug text-ink-2">
        {task.dueAt && (
          <p className={clsx(overdue && 'text-[var(--p-high)]')}>Due: {formatDue(task.dueAt)}</p>
        )}
        <p>
          Assignee: {task.assignee} <span className="text-ink-3">|</span> Assigner:{' '}
          {task.assigner}
        </p>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="flex min-w-0 flex-wrap gap-1">
          {task.tags.map((t) => (
            <TagChip key={t.label} tag={t} />
          ))}
        </div>
        <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-ink-2">
          <span
            className="size-2.5 rounded-full"
            style={{ background: PRIORITY_COLOR[task.priority] }}
          />
          {PRIORITY_LABEL[task.priority]}
        </span>
      </div>
    </div>
  )
}

/** Draggable card in a column. */
export const SortableTaskCard = memo(function SortableTaskCard({
  task,
  index,
}: {
  task: Task
  index: number
}) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: 'task' },
  })

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className="no-callout touch-manipulation outline-none focus-visible:rounded-2xl focus-visible:ring-2 focus-visible:ring-accent"
      data-task-id={task.id}
      {...attributes}
      {...listeners}
      aria-roledescription="Draggable task"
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
        className="relative cursor-grab active:cursor-grabbing"
      >
        <div className={clsx('transition-opacity duration-200', isDragging && 'opacity-0')}>
          <TaskCardView task={task} />
        </div>
        {/* Soft placeholder left behind where the card will land */}
        {isDragging && (
          <div aria-hidden className="absolute inset-0 rounded-2xl bg-card-ghost" />
        )}
      </motion.div>
    </div>
  )
})
