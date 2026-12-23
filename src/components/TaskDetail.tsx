import { useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { COLUMNS, type Board, type ColumnId, type Task } from '../types'
import { formatDue, formatDateTime, isOverdue } from '../lib/format'
import { formatSpan, plural, spanDays } from '../lib/dates'
import { allTasks, locate } from '../lib/boardOps'
import { isCarriedOver, type Range } from '../lib/range'
import { CloseButton } from './Sheet'
import { PRIORITY_COLOR, PRIORITY_LABEL, TagChip } from './TaskCard'
import { AttachmentGrid } from './Attachments'
import { Avatar } from './Avatar'
import { useAccount } from '../lib/account'

export const STATUS_COLOR: Record<ColumnId, string> = {
  backlog: 'var(--ink-3)',
  todo: 'var(--accent)',
  in_progress: 'var(--p-medium)',
  review: 'var(--tag-purple-ink)',
  done: 'var(--p-low)',
}

const columnTitle = (id: ColumnId) => COLUMNS.find((c) => c.id === id)!.title

interface Props {
  task: Task
  column: ColumnId
  board: Board
  range: Range
  onEdit: () => void
  onClose: () => void
  onOpenTask: (id: string) => void
  onDelete: () => void
  /** Open this attachment's preview on mount (from a copied link) */
  initialPreview?: string
}

export function TaskDetail({ task, column, board, range, onEdit, onClose, onOpenTask, onDelete, initialPreview }: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { member, memberName, me, canEditTask, canDeleteTask } = useAccount()
  const canEdit = canEditTask(task)
  const canDelete = canDeleteTask(task)
  const lockNote =
    task.assigneeId === me.id
      ? `Assigned by ${memberName(task.assignerId, 'a former teammate')}. Only they can change the details. You can still move it between columns.`
      : task.assigneeId
        ? `This is ${memberName(task.assigneeId)}’s task. You can view it but not change it.`
        : 'This task is unassigned. Only an admin can change it.'
  const person = (id: string, emptyLabel?: string) => (
    <span className="flex items-center justify-end gap-2">
      <Avatar member={member(id)} size={22} />
      {memberName(id, emptyLabel)}
      {id === me.id && <span className="text-ink-3">(You)</span>}
    </span>
  )
  const parent = task.parentId ? locate(board, task.parentId) : undefined
  const children = allTasks(board)
    .filter((t) => t.parentId === task.id)
    .map((t) => locate(board, t.id)!)
  const overdue = !!task.dueAt && column !== 'done' && isOverdue(task.dueAt)
  const carried = isCarriedOver(task, column, range)

  return (
    <div className="px-5 pt-4 pb-2 md:px-9 md:pt-7 md:pb-7">
      {/* Top bar */}
      <div className="mb-3 flex items-center justify-between gap-3">
        <StatusPill column={column} />
        <CloseButton onClick={onClose} />
      </div>

      {/* Title */}
      <h2 id="task-sheet-title" className="text-[22px] leading-tight font-semibold tracking-[-0.015em] md:text-[24px]">
        {task.title}
      </h2>
      {(carried || overdue) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {overdue && <Badge tone="danger">Overdue</Badge>}
          {carried && <Badge>Carried over from an earlier period</Badge>}
        </div>
      )}

      {/* Description */}
      <p className={clsx('mt-3 text-[15px] leading-relaxed whitespace-pre-wrap', task.description ? 'text-ink' : 'text-ink-3')}>
        {task.description || 'No description'}
      </p>

      {/* Properties */}
      <Group className="mt-5">
        <Row label="Assignee">{person(task.assigneeId)}</Row>
        <Row label="Assigner">{person(task.assignerId, 'Former teammate')}</Row>
        <Row label="Due date">
          {task.dueAt ? (
            <span className={clsx(overdue && 'text-[var(--p-high)]')}>{formatDue(task.dueAt)}</span>
          ) : (
            <span className="text-ink-3">No due date</span>
          )}
        </Row>
        {task.startOn && task.endOn && (
          <Row label="Schedule">
            {formatSpan(task.startOn, task.endOn)} <span className="text-ink-3">· {plural(spanDays(task.startOn, task.endOn), 'day')}</span>
          </Row>
        )}
        <Row label="Priority">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: PRIORITY_COLOR[task.priority] }} />
            {PRIORITY_LABEL[task.priority]}
          </span>
        </Row>
        <Row label="Status">{columnTitle(column)}</Row>
        {task.createdAt && <Row label="Created">{formatDateTime(task.createdAt)}</Row>}
        {task.completedAt && column === 'done' && <Row label="Completed">{formatDateTime(task.completedAt)}</Row>}
      </Group>

      {/* Tags */}
      <Section title="Tags">
        {task.tags.length ? (
          <div className="flex flex-wrap gap-1.5">
            {task.tags.map((t) => (
              <TagChip key={t.label} tag={t} size="md" />
            ))}
          </div>
        ) : (
          <Empty>No tags</Empty>
        )}
      </Section>

      {/* Subtask relationships */}
      <Section title="Subtask of">
        {parent ? (
          <Group>
            <TaskLink task={parent.task} column={parent.column} onOpen={onOpenTask} />
          </Group>
        ) : (
          <Empty>Not a subtask</Empty>
        )}
      </Section>

      {children.length > 0 && (
        <Section title={`Subtasks · ${children.filter((c) => c.column === 'done').length}/${children.length} done`}>
          <Group>
            {children.map((c) => (
              <TaskLink key={c.task.id} task={c.task} column={c.column} onOpen={onOpenTask} />
            ))}
          </Group>
        </Section>
      )}

      {/* Attachments */}
      <Section title="Attachments">
        {task.attachments?.length ? (
          <AttachmentGrid taskId={task.id} attachments={task.attachments} initialPreview={initialPreview} />
        ) : (
          <Empty>No attachments</Empty>
        )}
      </Section>

      {/* Footer — pinned to the bottom of the window so Edit is always reachable */}
      <div className="sticky bottom-0 -mx-5 mt-6 flex items-center gap-2.5 border-t border-[var(--line)] bg-[var(--sheet)] px-5 py-3 backdrop-blur-xl md:-mx-9 md:-mb-7 md:px-9 md:py-5">
        {!canEdit && (
          <p className="flex min-w-0 items-start gap-2 text-[13px] leading-snug text-ink-2">
            <svg viewBox="0 0 16 16" className="mt-0.5 size-3.5 shrink-0 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
              <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
              <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
            </svg>
            <span>
              {lockNote}
            </span>
          </p>
        )}
        {canDelete && (
        <AnimatePresence mode="wait" initial={false}>
          {confirmDelete ? (
            <motion.div
              key="confirm"
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.15 }}
              className="flex items-center gap-2"
            >
              <button
                type="button"
                onClick={onDelete}
                className="h-11 rounded-xl bg-[var(--p-high)] px-4 text-[15px] text-white transition-transform active:scale-[0.97]"
              >
                Delete task
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="h-11 rounded-xl px-3 text-[15px] text-ink-2 hover:bg-control-hover"
              >
                Keep
              </button>
            </motion.div>
          ) : (
            <motion.button
              key="delete"
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={() => setConfirmDelete(true)}
              className="h-11 rounded-xl px-3 text-[15px] text-[var(--p-high)] transition-[background-color,transform] hover:bg-control-hover active:scale-[0.97]"
            >
              Delete
            </motion.button>
          )}
        </AnimatePresence>
        )}
        <div className="flex-1" />
        {canEdit && (
        <button
          type="button"
          onClick={onEdit}
          className="flex h-11 items-center justify-center gap-2 rounded-xl bg-fab px-6 text-[15px] text-fab-ink transition-transform active:scale-[0.97] md:w-40"
        >
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M10.5 2.5l3 3L6 13H3v-3l7.5-7.5z" />
          </svg>
          Edit
        </button>
        )}
      </div>
    </div>
  )
}

function StatusPill({ column }: { column: ColumnId }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-control px-3 py-1 text-[13px] text-ink shadow-[0_0_0_0.5px_var(--line)]">
      <span className="size-2 rounded-full" style={{ background: STATUS_COLOR[column] }} />
      {columnTitle(column)}
    </span>
  )
}

function Badge({ children, tone }: { children: ReactNode; tone?: 'danger' }) {
  return (
    <span
      className={clsx(
        'rounded-full px-2.5 py-0.5 text-[12px] font-medium',
        tone === 'danger' ? 'bg-[color-mix(in_srgb,var(--p-high)_12%,transparent)] text-[var(--p-high)]' : 'bg-control text-ink-2',
      )}
    >
      {children}
    </span>
  )
}

/** iOS Settings-style grouped list */
function Group({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={clsx('divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-field shadow-[0_0_0_1px_var(--line)]', className)}>
      {children}
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 px-4 py-2 text-[15px]">
      <span className="text-ink-2">{label}</span>
      <span className="min-w-0 text-right">{children}</span>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="mb-2 px-1 text-[12px] font-medium tracking-wide text-ink-2 uppercase">{title}</h3>
      {children}
    </section>
  )
}

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="px-1 text-[14px] text-ink-3">{children}</p>
)

function TaskLink({ task, column, onOpen }: { task: Task; column: ColumnId; onOpen: (id: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(task.id)}
      className="flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left text-[15px] transition-colors hover:bg-control-hover active:bg-control-hover"
    >
      <span className="size-2 shrink-0 rounded-full" style={{ background: STATUS_COLOR[column] }} title={columnTitle(column)} />
      <span className={clsx('min-w-0 flex-1 truncate', column === 'done' && 'text-ink-2 line-through decoration-ink-3')}>
        {task.title}
      </span>
      <span className="shrink-0 text-[13px] text-ink-3">{columnTitle(column)}</span>
      <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M6 3.5 10.5 8 6 12.5" />
      </svg>
    </button>
  )
}
