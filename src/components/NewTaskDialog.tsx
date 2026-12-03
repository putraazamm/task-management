import { useEffect, useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, motion, useDragControls, type PanInfo } from 'motion/react'
import clsx from 'clsx'
import type { Priority, Tag, TagColor, Task } from '../types'
import { useMediaQuery } from '../lib/useMediaQuery'
import { TagChip, PRIORITY_COLOR } from './TaskCard'

const TAG_COLORS: TagColor[] = ['yellow', 'cyan', 'pink', 'green', 'purple', 'orange']

interface Props {
  open: boolean
  onClose: () => void
  onCreate: (task: Omit<Task, 'id'>) => void
  team: string[]
  currentUser: string
  knownTags: Tag[]
}

export function NewTaskDialog(props: Props) {
  const isPhone = useMediaQuery('(max-width: 767px)')
  const { open, onClose } = props
  const dragControls = useDragControls()

  useEffect(() => {
    if (!open) return
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > 120 || info.velocity.y > 600) onClose()
  }

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center">
          <motion.div
            aria-hidden
            onClick={onClose}
            className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-[10px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.32, 0.72, 0, 1] }}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-task-title"
            className={clsx(
              'relative w-full bg-[var(--sheet)] shadow-[var(--shadow-lift)] backdrop-blur-2xl',
              'max-h-[92dvh] overflow-y-auto rounded-t-[28px] pb-[max(20px,env(safe-area-inset-bottom))]',
              'md:max-w-[720px] md:rounded-[28px] md:pb-0',
            )}
            {...(isPhone
              ? {
                  initial: { y: '100%' },
                  animate: { y: 0 },
                  exit: { y: '100%' },
                  transition: { type: 'spring', stiffness: 380, damping: 40 },
                  drag: 'y' as const,
                  dragControls,
                  dragListener: false,
                  dragConstraints: { top: 0, bottom: 0 },
                  dragElastic: { top: 0, bottom: 0.6 },
                  onDragEnd,
                }
              : {
                  initial: { opacity: 0, scale: 0.94, y: 12 },
                  animate: { opacity: 1, scale: 1, y: 0 },
                  exit: { opacity: 0, scale: 0.96, y: 6, transition: { duration: 0.16 } },
                  transition: { type: 'spring', stiffness: 420, damping: 34 },
                })}
          >
            {isPhone && (
              <div
                onPointerDown={(e) => dragControls.start(e)}
                className="flex cursor-grab touch-none justify-center pt-2 pb-1"
              >
                <span className="h-1.5 w-10 rounded-full bg-ink-3/50" />
              </div>
            )}
            <TaskForm {...props} />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}

function TaskForm({ onClose, onCreate, team, currentUser, knownTags }: Props) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [assignee, setAssignee] = useState(currentUser)
  const [due, setDue] = useState('')
  const [priority, setPriority] = useState<Priority>('medium')
  const [tags, setTags] = useState<Tag[]>([])
  const [tagDraft, setTagDraft] = useState('')

  const suggestions = knownTags
    .filter((k) => !tags.some((t) => t.label.toLowerCase() === k.label.toLowerCase()))
    .filter((k) => k.label.toLowerCase().includes(tagDraft.trim().toLowerCase()))
    .slice(0, 6)

  const addTag = () => {
    const label = tagDraft.trim()
    setTagDraft('')
    if (!label || tags.some((t) => t.label.toLowerCase() === label.toLowerCase())) return
    const known = knownTags.find((t) => t.label.toLowerCase() === label.toLowerCase())
    const color = known?.color ?? TAG_COLORS[(knownTags.length + tags.length) % TAG_COLORS.length]
    setTags((ts) => [...ts, { label: known?.label ?? label, color }])
  }

  const onTagKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addTag()
    } else if (e.key === 'Backspace' && !tagDraft && tags.length) {
      setTags((ts) => ts.slice(0, -1))
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    onCreate({
      title: title.trim(),
      description: description.trim() || undefined,
      assignee,
      assigner: currentUser,
      dueAt: due ? new Date(due).toISOString() : undefined,
      priority,
      tags,
    })
  }

  return (
    <form onSubmit={submit} className="px-5 pt-4 pb-2 md:px-9 md:pt-7 md:pb-7">
      <div className="mb-4 flex items-center justify-between">
        <h2 id="new-task-title" className="text-[20px] font-medium tracking-[-0.01em]">
          New Task
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-8 place-items-center rounded-full text-ink-2 transition-[background-color,transform] hover:bg-control-hover active:scale-90"
        >
          <svg viewBox="0 0 16 16" className="size-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
          </svg>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        <Field label="Title" className="md:col-span-3">
          {(id) => (
            <input
              id={id}
              autoFocus
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What needs to be done?"
              className={inputCls}
            />
          )}
        </Field>

        <Field label="Description" className="md:col-span-3">
          {(id) => (
            <textarea
              id={id}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add details"
              className={clsx(inputCls, 'resize-none')}
            />
          )}
        </Field>

        <Field label="Assignee">
          {(id) => (
            <select id={id} value={assignee} onChange={(e) => setAssignee(e.target.value)} className={selectCls}>
              {team.map((m) => (
                <option key={m} value={m}>
                  {m === currentUser ? `${m} (You)` : m}
                </option>
              ))}
            </select>
          )}
        </Field>

        <Field label="Due Date">
          {(id) => (
            <input
              id={id}
              type="datetime-local"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className={clsx(inputCls, !due && 'text-ink-3')}
            />
          )}
        </Field>

        <Field label="Priority">
          {(id) => (
            <div className="flex items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-full" style={{ background: PRIORITY_COLOR[priority] }} />
              <select
                id={id}
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className={selectCls}
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
          )}
        </Field>

        <Field label="Tags" className="md:col-span-3">
          {(id) => (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <AnimatePresence initial={false}>
                {tags.map((t) => (
                  <motion.button
                    key={t.label}
                    type="button"
                    layout
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                    onClick={() => setTags((ts) => ts.filter((x) => x !== t))}
                    aria-label={`Remove tag ${t.label}`}
                  >
                    <TagChip tag={t} size="md" />
                  </motion.button>
                ))}
              </AnimatePresence>
              <input
                id={id}
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={onTagKey}
                onBlur={addTag}
                placeholder={tags.length ? 'Add another' : 'Type a tag, press Enter'}
                className={clsx(inputCls, 'min-w-[140px] flex-1')}
              />
              {suggestions.length > 0 && (
                <div className="flex w-full flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-ink-3">Suggested</span>
                  {suggestions.map((t) => (
                    <button
                      key={t.label}
                      type="button"
                      onClick={() => setTags((ts) => [...ts, t])}
                      className="opacity-60 transition-[opacity,transform] hover:opacity-100 active:scale-95"
                      aria-label={`Add tag ${t.label}`}
                    >
                      <TagChip tag={t} size="md" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </Field>
      </div>

      <div className="mt-5 flex gap-2.5 md:justify-end">
        <button
          type="button"
          onClick={onClose}
          className="h-11 flex-1 rounded-xl bg-control text-[15px] text-ink transition-[background-color,transform] hover:bg-control-hover active:scale-[0.97] md:w-40 md:flex-none"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!title.trim()}
          className="h-11 flex-1 rounded-xl bg-fab text-[15px] text-fab-ink transition-[opacity,transform] active:scale-[0.97] disabled:opacity-40 md:w-40 md:flex-none"
        >
          Confirm
        </button>
      </div>
    </form>
  )
}

const inputCls =
  'w-full bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3'
const selectCls = clsx(inputCls, 'appearance-none cursor-pointer pr-4')

function Field({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div
      className={clsx(
        'rounded-xl bg-field px-3 pt-1.5 pb-2 shadow-[0_0_0_1px_var(--line)] transition-shadow focus-within:shadow-[0_0_0_2px_var(--accent)]',
        className,
      )}
    >
      <label htmlFor={id} className="block text-[11px] font-medium text-ink-2">
        {label}
      </label>
      {children(id)}
    </div>
  )
}
