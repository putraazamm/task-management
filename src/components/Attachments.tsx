import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, type PanInfo } from 'motion/react'
import clsx from 'clsx'
import type { Attachment } from '../types'
import { attachmentPath, formatSize, getFile } from '../lib/attachments'
import { useMediaQuery } from '../lib/useMediaQuery'
import { LinkIcon, PaperclipIcon } from './TaskCard'
import { hostOf, safeHref } from '../lib/links'
import { copyText, toast } from './Toaster'

// ---------- helpers ----------

export function useBlobUrl(path: string) {
  const [state, setState] = useState<{ url: string | null; blob: Blob | null; missing: boolean }>({
    url: null,
    blob: null,
    missing: false,
  })
  useEffect(() => {
    let url: string | null = null
    let cancelled = false
    getFile(path)
      .then((blob) => {
        if (cancelled) return
        if (!blob) return setState({ url: null, blob: null, missing: true })
        url = URL.createObjectURL(blob)
        setState({ url, blob, missing: false })
      })
      .catch(() => !cancelled && setState({ url: null, blob: null, missing: true }))
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [path])
  return state
}

const kindOf = (a: Attachment) => {
  if (a.type.startsWith('image/')) return 'image'
  if (a.type === 'application/pdf') return 'pdf'
  if (a.type.startsWith('video/')) return 'video'
  if (a.type.startsWith('audio/')) return 'audio'
  if (a.type.startsWith('text/') || a.type === 'application/json') return 'text'
  return 'other'
}

const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toUpperCase().slice(0, 4) : 'FILE')

function download(url: string, name: string) {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/** Link that opens this app on the task with the file preview open. */
export const attachmentLink = (taskId: string, fileId: string) =>
  `${location.origin}${location.pathname}?task=${encodeURIComponent(taskId)}&file=${encodeURIComponent(fileId)}`

/** Escape closes only the top-most layer (menu/viewer), not the task window underneath. */
function useEscape(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onEscape()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active, onEscape])
}

// ---------- icons ----------

const Icon = ({ d, className = 'size-[18px]' }: { d: string; className?: string }) => (
  <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
)
const ICONS = {
  view: 'M1.8 10S4.8 4.5 10 4.5 18.2 10 18.2 10 15.2 15.5 10 15.5 1.8 10 1.8 10zM10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  download: 'M10 3v9.5M6 8.5l4 4 4-4M3.5 13.5v2a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-2',
  link: 'M8.5 11.5a3.5 3.5 0 0 0 5 0l2.5-2.5a3.5 3.5 0 0 0-5-5l-1 1M11.5 8.5a3.5 3.5 0 0 0-5 0L4 11a3.5 3.5 0 0 0 5 5l1-1',
  open: 'M11.5 3.5h5v5M16.5 3.5 9.5 10.5M14.5 11.5v3.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5h3.5',
  close: 'M5 5l10 10M15 5 5 15',
}

// ---------- grid ----------

export function AttachmentGrid({
  taskId,
  attachments,
  initialPreview,
}: {
  taskId: string
  attachments: Attachment[]
  /** Open this file's preview straight away (from a copied link) */
  initialPreview?: string
}) {
  const [preview, setPreview] = useState<Attachment | null>(
    () => attachments.find((a) => a.id === initialPreview && !a.url) ?? null,
  )

  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {attachments.map((a) =>
          a.url ? (
            <LinkTile key={a.id} attachment={a} />
          ) : (
            <AttachmentTile key={a.id} taskId={taskId} attachment={a} onView={() => setPreview(a)} />
          ),
        )}
      </div>
      <AttachmentViewer attachment={preview} taskId={taskId} onClose={() => setPreview(null)} />
    </>
  )
}

function AttachmentTile({
  taskId,
  attachment: a,
  onView,
}: {
  taskId: string
  attachment: Attachment
  onView: () => void
}) {
  const { url, missing } = useBlobUrl(attachmentPath(taskId, a.id))
  const [menuOpen, setMenuOpen] = useState(false)
  const tileRef = useRef<HTMLButtonElement>(null)
  const isImage = kindOf(a) === 'image'

  const actions: Action[] = [
    { id: 'view', label: 'View', icon: ICONS.view, run: onView },
    { id: 'download', label: 'Download', icon: ICONS.download, run: () => url && download(url, a.name) },
    {
      id: 'link',
      label: 'Copy link',
      icon: ICONS.link,
      run: async () => toast((await copyText(attachmentLink(taskId, a.id))) ? 'Link copied' : 'Couldn’t copy link'),
    },
    { id: 'open', label: 'Open in new tab', icon: ICONS.open, run: () => url && window.open(url, '_blank', 'noopener') },
  ]

  return (
    <>
      <button
        ref={tileRef}
        type="button"
        disabled={missing}
        onClick={() => setMenuOpen(true)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={missing ? 'File not found' : a.name}
        className={clsx(
          'group block w-full overflow-hidden rounded-2xl bg-field text-left shadow-[0_0_0_1px_var(--line)] transition-[transform,box-shadow] duration-200 active:scale-[0.98]',
          menuOpen && 'shadow-[0_0_0_2px_var(--accent)]',
          missing && 'cursor-not-allowed opacity-60',
        )}
      >
        <div className="grid aspect-[4/3] place-items-center overflow-hidden bg-control">
          {isImage && url ? (
            <motion.img
              src={url}
              alt=""
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <span className="flex flex-col items-center gap-1 text-ink-3">
              <PaperclipIcon className="size-5" />
              <span className="text-[11px] font-semibold tracking-wide">{missing ? 'Unavailable' : extOf(a.name)}</span>
            </span>
          )}
        </div>
        <div className="px-3 py-2">
          <p className="truncate text-[13px] text-ink">{a.name}</p>
          <p className="text-[11px] text-ink-3 tabular-nums">{formatSize(a.size)}</p>
        </div>
      </button>
      <ActionMenu
        open={menuOpen}
        anchor={tileRef}
        title={a.name}
        actions={actions}
        disabled={!url}
        onClose={() => setMenuOpen(false)}
      />
    </>
  )
}

/** A web link attached to a task: opens in a new tab or copies the address. */
function LinkTile({ attachment: a }: { attachment: Attachment }) {
  const href = safeHref(a.url)
  const [menuOpen, setMenuOpen] = useState(false)
  const tileRef = useRef<HTMLButtonElement>(null)
  const host = href ? hostOf(href) : 'Invalid link'

  const actions: Action[] = [
    { id: 'open', label: 'Open link', icon: ICONS.open, run: () => href && window.open(href, '_blank', 'noopener,noreferrer') },
    { id: 'link', label: 'Copy link', icon: ICONS.link, run: async () => href && toast((await copyText(href)) ? 'Link copied' : 'Couldn’t copy link') },
  ]

  return (
    <>
      <button
        ref={tileRef}
        type="button"
        disabled={!href}
        onClick={() => setMenuOpen(true)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={href ?? 'This link isn’t a valid web address'}
        className={clsx(
          'group block w-full overflow-hidden rounded-2xl bg-field text-left shadow-[0_0_0_1px_var(--line)] transition-[transform,box-shadow] duration-200 active:scale-[0.98]',
          menuOpen && 'shadow-[0_0_0_2px_var(--accent)]',
          !href && 'cursor-not-allowed opacity-60',
        )}
      >
        <div className="grid aspect-[4/3] place-items-center bg-[color-mix(in_srgb,var(--accent)_8%,var(--control))]">
          <span className="flex w-full flex-col items-center gap-1.5 text-accent">
            <span className="grid size-10 place-items-center rounded-full bg-[var(--card)] shadow-sm transition-transform duration-300 group-hover:scale-105">
              <LinkIcon className="size-5" />
            </span>
            <span className="max-w-[90%] truncate px-2 text-[11px] font-semibold tracking-wide">{host}</span>
          </span>
        </div>
        <div className="px-3 py-2">
          <p className="truncate text-[13px] text-ink">{a.name}</p>
          <p className="truncate text-[11px] text-ink-3">Link</p>
        </div>
      </button>
      <ActionMenu open={menuOpen} anchor={tileRef} title={a.name} actions={actions} disabled={false} onClose={() => setMenuOpen(false)} />
    </>
  )
}

// ---------- action menu ----------

interface Action {
  id: string
  label: string
  icon: string
  run: () => void
}

const MENU_W = 220
const ITEM_H = 40

function ActionMenu({
  open,
  anchor,
  title,
  actions,
  disabled,
  onClose,
}: {
  open: boolean
  anchor: React.RefObject<HTMLElement | null>
  title: string
  actions: Action[]
  disabled: boolean
  onClose: () => void
}) {
  const isPhone = useMediaQuery('(max-width: 767px)')
  const [pos, setPos] = useState<{ top: number; left: number; origin: string } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEscape(open, onClose)

  // Desktop: position next to the tile, flipping above it when there's no room below.
  const place = useCallback(() => {
    if (!anchor.current) return
    const r = anchor.current.getBoundingClientRect()
    const menuH = actions.length * ITEM_H + 8
    const below = r.bottom + 6 + menuH < window.innerHeight
    setPos({
      top: below ? r.bottom + 6 : r.top - 6 - menuH,
      left: Math.min(Math.max(8, r.left), window.innerWidth - MENU_W - 8),
      origin: below ? 'top left' : 'bottom left',
    })
  }, [anchor, actions.length])

  useLayoutEffect(() => {
    if (open && !isPhone) place()
  }, [open, isPhone, place])

  useEffect(() => {
    if (!open || isPhone) return
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node)) onClose()
    }
    // Follow the tile if the window scrolls or resizes while the menu is open.
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open, isPhone, anchor, onClose, place])

  useEffect(() => {
    if (open) requestAnimationFrame(() => menuRef.current?.querySelector('button')?.focus())
  }, [open])

  const choose = (a: Action) => {
    onClose()
    a.run()
  }

  const items = (cls: string) =>
    actions.map((a) => (
      <button
        key={a.id}
        type="button"
        role="menuitem"
        disabled={disabled && a.id !== 'link'}
        onClick={() => choose(a)}
        className={clsx('flex w-full items-center gap-3 text-left text-ink outline-none disabled:opacity-40', cls)}
      >
        <Icon d={a.icon} className="size-[18px] shrink-0 text-ink-2" />
        {a.label}
      </button>
    ))

  return createPortal(
    <AnimatePresence>
      {open &&
        (isPhone ? (
          // iOS-style action sheet
          <div key="sheet" className="fixed inset-0 z-[70] flex items-end">
            <motion.div
              className="absolute inset-0 bg-black/30"
              onClick={onClose}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            />
            <motion.div
              ref={menuRef}
              role="menu"
              aria-label={title}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 40 }}
              className="relative w-full space-y-2 px-2 pb-[max(8px,env(safe-area-inset-bottom))]"
            >
              <div className="overflow-hidden rounded-[14px] bg-[var(--sheet)] backdrop-blur-2xl">
                <p className="truncate border-b border-[var(--line)] px-4 py-3 text-center text-[13px] text-ink-2">{title}</p>
                <div className="divide-y divide-[var(--line)]">
                  {items('h-14 justify-center px-4 text-[17px] active:bg-control-hover')}
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="h-14 w-full rounded-[14px] bg-[var(--sheet)] text-[17px] font-semibold text-accent backdrop-blur-2xl active:bg-control-hover"
              >
                Cancel
              </button>
            </motion.div>
          </div>
        ) : (
          pos && (
            <motion.div
              key="popover"
              ref={menuRef}
              role="menu"
              aria-label={title}
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }}
              transition={{ type: 'spring', stiffness: 520, damping: 32 }}
              style={{ top: pos.top, left: pos.left, width: MENU_W, transformOrigin: pos.origin }}
              className="fixed z-[70] rounded-2xl bg-[var(--sheet)] p-1 shadow-[var(--shadow-lift)] backdrop-blur-xl"
            >
              {items('h-10 rounded-xl px-3 text-[14px] hover:bg-control-hover focus-visible:bg-control-hover')}
            </motion.div>
          )
        ))}
    </AnimatePresence>,
    document.body,
  )
}

// ---------- viewer ----------

export function AttachmentViewer({
  attachment,
  taskId,
  onClose,
}: {
  attachment: Attachment | null
  taskId: string
  onClose: () => void
}) {
  useEscape(!!attachment, onClose)

  return createPortal(
    <AnimatePresence>
      {attachment && <ViewerBody key={attachment.id} attachment={attachment} taskId={taskId} onClose={onClose} />}
    </AnimatePresence>,
    document.body,
  )
}

function ViewerBody({ attachment: a, taskId, onClose }: { attachment: Attachment; taskId: string; onClose: () => void }) {
  const { url, blob, missing } = useBlobUrl(attachmentPath(taskId, a.id))
  const kind = kindOf(a)
  const [text, setText] = useState<string | null>(null)

  useEffect(() => {
    if (kind === 'text' && blob) blob.text().then((t) => setText(t.slice(0, 200_000)))
  }, [kind, blob])

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (Math.abs(info.offset.y) > 120 || Math.abs(info.velocity.y) > 700) onClose()
  }

  let body: ReactNode
  if (missing) body = <NoPreview a={a} message="This file couldn’t be found. It may have been removed." />
  else if (!url) body = null
  else if (kind === 'image')
    body = (
      <motion.img
        src={url}
        alt={a.name}
        drag="y"
        dragSnapToOrigin
        dragElastic={0.5}
        onDragEnd={onDragEnd}
        className="max-h-full max-w-full cursor-grab touch-none rounded-lg object-contain shadow-2xl select-none active:cursor-grabbing"
        draggable={false}
      />
    )
  else if (kind === 'pdf') body = <iframe src={url} title={a.name} className="size-full rounded-lg bg-white" />
  else if (kind === 'video') body = <video src={url} controls autoPlay className="max-h-full max-w-full rounded-lg" />
  else if (kind === 'audio') body = <audio src={url} controls autoPlay className="w-full max-w-md" />
  else if (kind === 'text')
    body = (
      <pre className="size-full overflow-auto rounded-lg bg-[var(--card)] p-4 text-[13px] whitespace-pre-wrap text-ink">
        {text ?? ''}
      </pre>
    )
  else body = <NoPreview a={a} message="No preview for this file type." />

  const barBtn =
    'grid size-9 place-items-center rounded-full bg-white/10 text-white transition-[background-color,transform] hover:bg-white/20 active:scale-90 disabled:opacity-40'

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-label={`Preview of ${a.name}`}
      className="fixed inset-0 z-[75] flex flex-col bg-black/85 backdrop-blur-xl"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.18 } }}
      transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
    >
      <div className="flex items-center gap-2 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3 text-white">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-medium">{a.name}</p>
          <p className="text-[12px] text-white/60 tabular-nums">{formatSize(a.size)}</p>
        </div>
        <button type="button" aria-label="Download" disabled={!url} onClick={() => url && download(url, a.name)} className={barBtn}>
          <Icon d={ICONS.download} />
        </button>
        <button
          type="button"
          aria-label="Copy link"
          onClick={async () => toast((await copyText(attachmentLink(taskId, a.id))) ? 'Link copied' : 'Couldn’t copy link')}
          className={barBtn}
        >
          <Icon d={ICONS.link} />
        </button>
        <button type="button" aria-label="Open in new tab" disabled={!url} onClick={() => url && window.open(url, '_blank', 'noopener')} className={barBtn}>
          <Icon d={ICONS.open} />
        </button>
        <button type="button" aria-label="Close preview" onClick={onClose} className={barBtn}>
          <Icon d={ICONS.close} />
        </button>
      </div>
      <motion.div
        className="flex min-h-0 flex-1 items-center justify-center px-4 pb-[max(16px,env(safe-area-inset-bottom))]"
        onClick={(e) => e.target === e.currentTarget && onClose()}
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      >
        {body}
      </motion.div>
    </motion.div>
  )
}

function NoPreview({ a, message }: { a: Attachment; message: string }) {
  return (
    <div className="flex flex-col items-center gap-3 text-center text-white/80">
      <div className="grid size-20 place-items-center rounded-2xl bg-white/10">
        <span className="text-[13px] font-semibold tracking-wide">{extOf(a.name)}</span>
      </div>
      <p className="text-[15px]">{message}</p>
    </div>
  )
}
