import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { createNote, deleteNote, fetchPreviews, listNotes, subscribeNotes, updateNote, type Note, type NoteItem } from '../../lib/notes'
import type { Member } from '../../types'
import { Avatar } from '../Avatar'
import { toast } from '../Toaster'
import { NotePreview } from './items'

function edited(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'Edited just now'
  if (s < 3600) return `Edited ${Math.floor(s / 60)} min ago`
  if (s < 86400) return `Edited ${Math.floor(s / 3600)} h ago`
  if (s < 86400 * 7) return `Edited ${Math.floor(s / 86400)} d ago`
  return `Edited ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
}

/** The Notes page: your canvases and the ones your department shares with you. */
export function NotesHome({
  me,
  member,
  onOpen,
  createSignal,
  refreshSignal,
}: {
  me: Member
  member: (id: string) => Member | undefined
  onOpen: (n: Note) => void
  /** Bumps when the + button asks for a new canvas */
  createSignal: number
  /** Bumps when a canvas closes: names and thumbnails may have changed */
  refreshSignal: number
}) {
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [previews, setPreviews] = useState<Map<string, NoteItem[]>>(new Map())
  const [error, setError] = useState(false)

  const load = useCallback(async () => {
    try {
      const list = await listNotes()
      setNotes(list)
      setError(false)
      setPreviews(await fetchPreviews(list.map((n) => n.id)))
    } catch {
      setError(true)
    }
  }, [])

  useEffect(() => {
    void load()
    let t: number | undefined
    const off = subscribeNotes(() => {
      window.clearTimeout(t)
      t = window.setTimeout(() => void load(), 400)
    })
    // Thumbnails catch up when you come back from a canvas.
    const onFocus = () => void load()
    addEventListener('focus', onFocus)
    return () => {
      off()
      window.clearTimeout(t)
      removeEventListener('focus', onFocus)
    }
  }, [load])

  useEffect(() => {
    if (refreshSignal) void load()
  }, [refreshSignal, load])

  const [creating, setCreating] = useState(false)
  const create = async () => {
    if (creating) return
    setCreating(true)
    try {
      const n = await createNote('Untitled')
      setNotes((prev) => [n, ...(prev ?? [])])
      onOpen(n)
    } catch {
      toast('Couldn’t create a canvas')
    } finally {
      setCreating(false)
    }
  }
  const seen = useRef(createSignal)
  useEffect(() => {
    if (createSignal !== seen.current) {
      seen.current = createSignal
      void create()
    }
  }, [createSignal])

  const mine = notes?.filter((n) => n.ownerId === me.id) ?? []
  const shared = notes?.filter((n) => n.ownerId !== me.id) ?? []

  const remove = async (n: Note) => {
    setNotes((prev) => prev?.filter((x) => x.id !== n.id) ?? null)
    try {
      await deleteNote(n.id)
      toast(`“${n.title}” deleted`)
    } catch {
      toast('Couldn’t delete it')
      void load()
    }
  }
  const rename = async (n: Note, title: string) => {
    setNotes((prev) => prev?.map((x) => (x.id === n.id ? { ...x, title } : x)) ?? null)
    try {
      await updateNote(n.id, { title })
    } catch {
      toast('Couldn’t rename')
      void load()
    }
  }

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-28 md:px-8 lg:px-[6%]" data-tour="notes">
      {error && (
        <p className="mb-4 text-[14px] text-[var(--p-high)]">
          Couldn’t load your notes.{' '}
          <button type="button" onClick={load} className="underline">
            Try again
          </button>
        </p>
      )}

      <Section title="My canvases" count={notes ? mine.length : undefined}>
        <motion.button
          type="button"
          onClick={create}
          disabled={creating}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.97 }}
          transition={{ type: 'spring', bounce: 0.3, duration: 0.4 }}
          className="group flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed border-[var(--line)] text-ink-2 transition-colors hover:border-accent hover:text-accent"
        >
          <span className="grid size-12 place-items-center rounded-full bg-control transition-colors group-hover:bg-[color-mix(in_srgb,var(--accent)_14%,transparent)]">
            <svg viewBox="0 0 20 20" className="size-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M10 4v12M4 10h12" />
            </svg>
          </span>
          <span className="text-[15px] font-medium">{creating ? 'Creating…' : 'New canvas'}</span>
        </motion.button>
        {mine.map((n, i) => (
          <NoteCard key={n.id} note={n} index={i + 1} items={previews.get(n.id)} mine onOpen={() => onOpen(n)} onDelete={() => remove(n)} onRename={(t) => rename(n, t)} />
        ))}
        {!notes && !error && [0, 1].map((k) => <div key={k} className="aspect-[4/3] animate-pulse rounded-[22px] bg-column" />)}
      </Section>

      {shared.length > 0 && (
        <Section title="Shared with me" count={shared.length}>
          {shared.map((n, i) => (
            <NoteCard key={n.id} note={n} index={i} items={previews.get(n.id)} owner={member(n.ownerId)} onOpen={() => onOpen(n)} />
          ))}
        </Section>
      )}

      {notes && notes.length === 0 && (
        <p className="mt-2 max-w-[420px] text-[14px] text-ink-3">
          A canvas is a free space for ideas: write anywhere, drop in photos, sketch, add sticky notes, shapes, arrows and tables. Keep it to yourself or share it with your department.
        </p>
      )}
    </div>
  )
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 flex items-baseline gap-2 px-1">
        <span className="text-[17px] font-medium tracking-[-0.01em]">{title}</span>
        {count !== undefined && <span className="text-[13px] text-ink-3 tabular-nums">{count}</span>}
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-5">{children}</div>
    </section>
  )
}

const SHARE_LABEL = { private: '', view: 'Shared · view only', edit: 'Shared · can edit' }

function NoteCard({
  note,
  index,
  items,
  mine,
  owner,
  onOpen,
  onDelete,
  onRename,
}: {
  note: Note
  index: number
  items?: NoteItem[]
  mine?: boolean
  owner?: Member
  onOpen: () => void
  onDelete?: () => void
  onRename?: (t: string) => void
}) {
  const [menu, setMenu] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [title, setTitle] = useState(note.title)
  const menuRef = useRef<HTMLDivElement>(null)
  useEffect(() => setTitle(note.title), [note.title])
  useEffect(() => {
    if (!menu) return
    const out = (e: PointerEvent) => !menuRef.current?.contains(e.target as Node) && (setMenu(false), setConfirm(false))
    document.addEventListener('pointerdown', out)
    return () => document.removeEventListener('pointerdown', out)
  }, [menu])

  const commitRename = () => {
    setRenaming(false)
    const t = title.trim().slice(0, 120) || 'Untitled'
    setTitle(t)
    if (t !== note.title) onRename?.(t)
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ type: 'spring', bounce: 0.25, duration: 0.45, delay: Math.min(index, 8) * 0.035 }}
      className="group relative"
    >
      <motion.button
        type="button"
        onClick={onOpen}
        whileHover={{ y: -3 }}
        whileTap={{ scale: 0.97 }}
        transition={{ type: 'spring', bounce: 0.35, duration: 0.35 }}
        aria-label={`Open ${note.title}`}
        className="block w-full overflow-hidden rounded-[22px] bg-[var(--card)] text-left shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-lift)]"
      >
        <div
          className="aspect-[16/10] w-full border-b border-[var(--line)] p-3"
          style={{ backgroundImage: 'radial-gradient(var(--pattern-dot) 0.8px, transparent 1px)', backgroundSize: '12px 12px' }}
        >
          {items?.length ? <NotePreview items={items} /> : <div className="grid size-full place-items-center text-[12px] text-ink-3">Empty</div>}
        </div>
        <div className="px-3.5 pt-2.5 pb-3">
          {renaming ? (
            <input
              autoFocus
              aria-label="Canvas name"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              onBlur={commitRename}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur()
              }}
              className="w-full rounded-md bg-control px-1.5 py-0.5 text-[14px] font-medium outline-none focus:shadow-[0_0_0_2px_var(--accent)]"
            />
          ) : (
            <p className="truncate pr-6 text-[14px] font-medium">{note.title}</p>
          )}
          <div className="mt-1 flex items-center gap-1.5 text-[12px] text-ink-3">
            {!mine && owner && <Avatar member={owner} size={16} />}
            <span className="truncate">{!mine && owner ? `${owner.name} · ` : ''}{edited(note.updatedAt)}</span>
          </div>
          {mine && note.sharing !== 'private' && (
            <span className="mt-1.5 inline-block rounded-full bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] px-2 py-0.5 text-[11px] font-medium text-accent">{SHARE_LABEL[note.sharing]}</span>
          )}
          {!mine && <span className="mt-1.5 inline-block rounded-full bg-control px-2 py-0.5 text-[11px] font-medium text-ink-2">{note.sharing === 'edit' ? 'You can edit' : 'View only'}</span>}
        </div>
      </motion.button>

      {mine && (
        <div ref={menuRef} className="absolute right-2 bottom-[3.1rem]">
          <button
            type="button"
            aria-label={`Options for ${note.title}`}
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((m) => !m)}
            className={clsx(
              'grid size-7 place-items-center rounded-full text-ink-2 transition-[opacity,background-color] hover:bg-control-hover hover:text-ink',
              menu ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
            )}
          >
            <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
              <circle cx="3.5" cy="8" r="1.3" />
              <circle cx="8" cy="8" r="1.3" />
              <circle cx="12.5" cy="8" r="1.3" />
            </svg>
          </button>
          <AnimatePresence>
            {menu && (
              <motion.div
                role="menu"
                initial={{ opacity: 0, scale: 0.92, y: 4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.1 } }}
                transition={{ type: 'spring', bounce: 0.2, duration: 0.3 }}
                style={{ transformOrigin: 'bottom right' }}
                className="absolute right-0 bottom-full z-20 mb-1 w-44 rounded-2xl bg-[var(--sheet)] p-1 shadow-[var(--shadow-lift)] backdrop-blur-xl"
              >
                {confirm ? (
                  <>
                    <p className="px-3 pt-2 pb-1 text-[12px] text-ink-2">Delete this canvas for everyone?</p>
                    <button role="menuitem" type="button" onClick={() => (setMenu(false), onDelete?.())} className="w-full rounded-xl px-3 py-2 text-left text-[14px] font-medium text-[var(--p-high)] hover:bg-control-hover">
                      Delete
                    </button>
                    <button role="menuitem" type="button" onClick={() => setConfirm(false)} className="w-full rounded-xl px-3 py-2 text-left text-[14px] hover:bg-control-hover">
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button role="menuitem" type="button" onClick={() => (setMenu(false), setRenaming(true))} className="w-full rounded-xl px-3 py-2 text-left text-[14px] hover:bg-control-hover">
                      Rename
                    </button>
                    <button role="menuitem" type="button" onClick={() => setConfirm(true)} className="w-full rounded-xl px-3 py-2 text-left text-[14px] text-[var(--p-high)] hover:bg-control-hover">
                      Delete…
                    </button>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </motion.div>
  )
}
