import { useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { COLUMNS, type Attachment, type ColumnId, type Priority, type Tag, type TagColor, type Task } from '../types'
import { attachmentPath, formatSize, putFile } from '../lib/attachments'
import { CloseButton } from './Sheet'
import { useAccount } from '../lib/account'
import { hostOf, normalizeUrl } from '../lib/links'
import { LinkIcon, PRIORITY_COLOR, PaperclipIcon, TagChip } from './TaskCard'

const TAG_COLORS: TagColor[] = ['yellow', 'cyan', 'pink', 'green', 'purple', 'orange']
const MAX_FILE_BYTES = 20 * 1024 * 1024

export type TaskDraft = Omit<Task, 'id'>

interface Props {
  mode: 'create' | 'edit'
  /** Id of the task (pre-generated for new tasks, so files can be stored under it) */
  taskId: string
  initial?: Task
  initialColumn: ColumnId
  knownTags: Tag[]
  /** Pre-selected assignee for new tasks (admins viewing a teammate's board) */
  defaultAssigneeId?: string
  /** Department board a new task goes on */
  departmentId?: string
  /** Tasks that can be chosen as a parent */
  parentOptions: Task[]
  onSubmit: (draft: TaskDraft, column: ColumnId) => void
  onCancel: () => void
  onClose: () => void
}

const pad = (n: number) => String(n).padStart(2, '0')
/** ISO → value for <input type="datetime-local"> in local time */
const toLocalInput = (iso?: string) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

interface PendingFile {
  meta: Attachment
  file?: File // present only for files added in this session (not yet stored)
}

export function TaskForm({
  mode,
  taskId,
  initial,
  initialColumn,
  defaultAssigneeId,
  departmentId: boardDepartmentId,
  knownTags,
  parentOptions,
  onSubmit,
  onCancel,
  onClose,
}: Props) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const { me, members, isAdmin, departments } = useAccount()
  const [assigneeId, setAssigneeId] = useState(initial?.assigneeId ?? defaultAssigneeId ?? me.id)
  const [departmentId, setDepartmentId] = useState(
    initial?.departmentId ?? boardDepartmentId ?? me.departmentId ?? departments[0]?.id ?? '',
  )
  // Admins can assign to anyone in the task's department, or to another admin.
  const assignable = isAdmin
    ? members.filter((m) => m.departmentId === departmentId || m.role === 'admin' || m.id === assigneeId)
    : members.filter((m) => m.id === me.id)
  const [due, setDue] = useState(toLocalInput(initial?.dueAt))
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? 'medium')
  const [column, setColumn] = useState<ColumnId>(initialColumn)
  const [parentId, setParentId] = useState(initial?.parentId ?? '')
  const [tags, setTags] = useState<Tag[]>(initial?.tags ?? [])
  const [tagDraft, setTagDraft] = useState('')
  const [files, setFiles] = useState<PendingFile[]>(
    (initial?.attachments ?? []).map((meta) => ({ meta })),
  )
  const [fileError, setFileError] = useState('')
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const [linkTitle, setLinkTitle] = useState('')
  const [linkError, setLinkError] = useState('')
  const [saving, setSaving] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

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

  const addFiles = (list: FileList | null) => {
    if (!list) return
    const tooBig = [...list].filter((f) => f.size > MAX_FILE_BYTES)
    setFileError(tooBig.length ? `${tooBig.map((f) => f.name).join(', ')} is over 20 MB` : '')
    const ok = [...list].filter((f) => f.size <= MAX_FILE_BYTES)
    setFiles((fs) => [
      ...fs,
      ...ok.map((file) => ({
        file,
        meta: { id: crypto.randomUUID(), name: file.name, size: file.size, type: file.type },
      })),
    ])
    if (fileInput.current) fileInput.current.value = ''
  }

  const addLink = () => {
    const url = normalizeUrl(linkUrl)
    if (!url) return setLinkError('Enter a valid web address, e.g. figma.com/file/…')
    setFiles((fs) => [
      ...fs,
      { meta: { id: crypto.randomUUID(), name: linkTitle.trim() || hostOf(url), size: 0, type: 'text/uri-list', url } },
    ])
    setLinkUrl('')
    setLinkTitle('')
    setLinkError('')
    setLinkOpen(false)
  }

  /** Enter in the link fields adds the link instead of submitting the whole form. */
  const onLinkKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      addLink()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      setLinkOpen(false)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim() || saving) return
    setSaving(true)
    try {
      // Store newly added files first, so the task never points at a missing file.
      await Promise.all(files.filter((f) => f.file).map((f) => putFile(attachmentPath(taskId, f.meta.id), f.file!)))
    } catch {
      setFileError('Couldn’t upload attachments. Check your connection and try again.')
      setSaving(false)
      return
    }
    onSubmit(
      {
        title: title.trim(),
        description: description.trim() || undefined,
        assigneeId,
        assignerId: initial?.assignerId ?? me.id,
        dueAt: due ? new Date(due).toISOString() : undefined,
        priority,
        tags,
        parentId: parentId || undefined,
        attachments: files.map((f) => f.meta),
        createdAt: initial?.createdAt ?? new Date().toISOString(),
        departmentId,
        completedAt: initial?.completedAt,
      },
      column,
    )
  }

  return (
    <form onSubmit={submit} className="px-5 pt-4 pb-2 md:px-9 md:pt-7 md:pb-7">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="task-sheet-title" className="text-[20px] font-medium tracking-[-0.01em]">
          {mode === 'create' ? 'New Task' : 'Edit Task'}
        </h2>
        <CloseButton onClick={onClose} />
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        <Field label="Title" className="md:col-span-3">
          {(id) => (
            <input
              id={id}
              autoFocus={mode === 'create'}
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

        <Field label="Assignee" chevron>
          {(id) => (
            <select
              id={id}
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              disabled={!isAdmin}
              title={isAdmin ? undefined : 'Only admins can assign tasks to others'}
              className={clsx(selectCls, !isAdmin && 'cursor-default opacity-100')}
            >
              {assignable.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id === me.id ? `${m.name} (You)` : m.name}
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

        <Field label="Priority" chevron>
          {(id) => (
            <div className="flex items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-full" style={{ background: PRIORITY_COLOR[priority] }} />
              <select id={id} value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className={selectCls}>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
          )}
        </Field>

        <Field label="Status" chevron>
          {(id) => (
            <select id={id} value={column} onChange={(e) => setColumn(e.target.value as ColumnId)} className={selectCls}>
              {COLUMNS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
        </Field>

        {isAdmin && departments.length > 1 && (
          <Field label="Department" chevron>
            {(id) => (
              <select
                id={id}
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className={selectCls}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}

        <Field label="Subtask of" className={isAdmin && departments.length > 1 ? undefined : 'md:col-span-2'} chevron>
          {(id) => (
            <select
              id={id}
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className={clsx(selectCls, 'truncate', !parentId && 'text-ink-3')}
            >
              <option value="">None</option>
              {parentOptions.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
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

        <Field label="Attachments" className="md:col-span-3">
          {(id) => (
            <div className="pt-1">
              <AnimatePresence initial={false}>
                {files.map((f) => (
                  <motion.div
                    key={f.meta.id}
                    layout
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                    className="overflow-hidden"
                  >
                    <div className="flex items-center gap-2 py-1 text-[14px]">
                      {f.meta.url ? (
                        <LinkIcon className="size-3.5 shrink-0 text-accent" />
                      ) : (
                        <PaperclipIcon className="size-3.5 shrink-0 text-ink-3" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{f.meta.name}</span>
                      <span className="max-w-[40%] shrink-0 truncate text-[12px] text-ink-3 tabular-nums">
                        {f.meta.url ? hostOf(f.meta.url) : formatSize(f.meta.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFiles((fs) => fs.filter((x) => x !== f))}
                        aria-label={`Remove ${f.meta.name}`}
                        className="grid size-6 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-control-hover hover:text-ink"
                      >
                        <svg viewBox="0 0 16 16" className="size-3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                          <path d="M4 4l8 8M12 4l-8 8" />
                        </svg>
                      </button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
              <input
                id={id}
                ref={fileInput}
                type="file"
                multiple
                onChange={(e) => addFiles(e.target.files)}
                className="sr-only"
              />
              <AnimatePresence initial={false}>
                {linkOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                    className="overflow-hidden"
                  >
                    <div className="mt-1.5 flex flex-col gap-1.5 rounded-xl bg-control/60 p-2 sm:flex-row sm:items-center">
                      <input
                        autoFocus
                        type="url"
                        inputMode="url"
                        aria-label="Link address"
                        placeholder="Paste a link (https://…)"
                        value={linkUrl}
                        onChange={(e) => {
                          setLinkUrl(e.target.value)
                          setLinkError('')
                        }}
                        onKeyDown={onLinkKey}
                        className="min-w-0 flex-[2] rounded-lg bg-field px-2.5 py-1.5 text-[14px] outline-none placeholder:text-ink-3 focus:shadow-[0_0_0_2px_var(--accent)]"
                      />
                      <input
                        aria-label="Link title (optional)"
                        placeholder="Title (optional)"
                        value={linkTitle}
                        maxLength={120}
                        onChange={(e) => setLinkTitle(e.target.value)}
                        onKeyDown={onLinkKey}
                        className="min-w-0 flex-1 rounded-lg bg-field px-2.5 py-1.5 text-[14px] outline-none placeholder:text-ink-3 focus:shadow-[0_0_0_2px_var(--accent)]"
                      />
                      <div className="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          onClick={addLink}
                          disabled={!linkUrl.trim()}
                          className="flex-1 rounded-lg bg-fab px-3 py-1.5 text-[13px] text-fab-ink transition-[opacity,transform] active:scale-95 disabled:opacity-40"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLinkOpen(false)
                            setLinkError('')
                          }}
                          className="rounded-lg px-2.5 py-1.5 text-[13px] text-ink-2 hover:bg-control-hover"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                    {linkError && <p className="mt-1 text-[12px] text-[var(--p-high)]">{linkError}</p>}
                  </motion.div>
                )}
              </AnimatePresence>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <label
                  htmlFor={id}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-control px-3 py-1 text-[13px] text-ink transition-[background-color,transform] hover:bg-control-hover active:scale-95"
                >
                  <span className="text-[15px] leading-none">+</span> Add files
                </label>
                {!linkOpen && (
                  <button
                    type="button"
                    onClick={() => setLinkOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-control px-3 py-1 text-[13px] text-ink transition-[background-color,transform] hover:bg-control-hover active:scale-95"
                  >
                    <LinkIcon className="size-3.5" /> Add link
                  </button>
                )}
              </div>
              {fileError && <p className="mt-1 text-[12px] text-[var(--p-high)]">{fileError}</p>}
            </div>
          )}
        </Field>
      </div>

      <div className="mt-5 flex gap-2.5 md:justify-end">
        <button
          type="button"
          onClick={onCancel}
          className="h-11 flex-1 rounded-xl bg-control text-[15px] text-ink transition-[background-color,transform] hover:bg-control-hover active:scale-[0.97] md:w-40 md:flex-none"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!title.trim() || saving}
          className="h-11 flex-1 rounded-xl bg-fab text-[15px] text-fab-ink transition-[opacity,transform] active:scale-[0.97] disabled:opacity-40 md:w-40 md:flex-none"
        >
          {mode === 'create' ? 'Confirm' : 'Save'}
        </button>
      </div>
    </form>
  )
}

const inputCls = 'w-full bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3'
const selectCls = clsx(inputCls, 'appearance-none cursor-pointer pr-5')

function Field({
  label,
  className,
  chevron,
  children,
}: {
  label: string
  className?: string
  chevron?: boolean
  children: (id: string) => ReactNode
}) {
  const id = useId()
  return (
    <div
      className={clsx(
        'relative min-w-0 rounded-xl bg-field px-3 pt-1.5 pb-2 shadow-[0_0_0_1px_var(--line)] transition-shadow focus-within:shadow-[0_0_0_2px_var(--accent)]',
        className,
      )}
    >
      <label htmlFor={id} className="block text-[11px] font-medium text-ink-2">
        {label}
      </label>
      {children(id)}
      {chevron && (
        <svg viewBox="0 0 16 16" className="pointer-events-none absolute right-3 bottom-3 size-3.5 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 6l4 4 4-4" />
        </svg>
      )}
    </div>
  )
}
