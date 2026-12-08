import { useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import type { Member } from '../types'
import {
  LABEL_PRESETS,
  MAX_LABEL,
  removeAccount,
  setLabel,
  startAddingAccount,
  switchTo,
  useSavedAccounts,
  type SavedAccount,
} from '../lib/accounts'
import { Avatar } from './Avatar'
import { toast } from './Toaster'

const asMember = (a: SavedAccount) => ({ id: a.id, name: a.name, avatar: a.avatar }) as Member

/** Small grey chip, e.g. "Work". */
export function LabelChip({ label, className }: { label: string; className?: string }) {
  return (
    <span className={clsx('inline-block max-w-[9rem] truncate rounded-full bg-control px-2 py-px align-middle text-[11px] font-medium text-ink-2', className)}>
      {label}
    </span>
  )
}

/** One saved account: photo, name + label, email. Used here and on the sign-in screen. */
export function AccountRow({ account, onClick, trailing }: { account: SavedAccount; onClick?: () => void; trailing?: ReactNode }) {
  const body = (
    <>
      <Avatar member={asMember(account)} size={36} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[15px] text-ink">{account.name}</span>
          {account.label && <LabelChip label={account.label} />}
        </span>
        <span className="block truncate text-[13px] text-ink-3">
          {account.expired ? 'Signed out. Tap to sign in again' : account.email}
        </span>
      </span>
    </>
  )
  return (
    <div className="flex min-h-14 items-center gap-1 pr-2">
      {onClick ? (
        <button type="button" onClick={onClick} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left">
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4">{body}</div>
      )}
      {trailing}
    </div>
  )
}

/**
 * Settings → under your name: switch between accounts saved on this device, label them
 * (Personal, Work, or your own word), add another account, or take one off this device.
 */
export function AccountSwitcher({ currentId, label }: { currentId: string; label?: string }) {
  const accounts = useSavedAccounts()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // The one in use first, then most recently used.
  const list = [...accounts].sort((a, b) => (a.id === currentId ? -1 : b.id === currentId ? 1 : b.lastUsed - a.lastUsed))
  const others = list.length - 1

  const use = async (a: SavedAccount) => {
    if (a.id === currentId || busy) return
    if (a.expired) return startAddingAccount(a.email)
    setBusy(a.id)
    const ok = await switchTo(a.id)
    setBusy(null)
    if (ok) toast(`Switched to ${a.name}${a.label ? ` (${a.label})` : ''}`)
    else {
      toast('That sign-in ran out. Enter the password again')
      void startAddingAccount(a.email)
    }
  }

  return (
    <div className="mt-3 w-full">
      <div className="flex justify-center">
        <button
          type="button"
          aria-expanded={open}
          data-tour="s-accounts"
          onClick={() => setOpen((o) => !o)}
          className={clsx(
            'flex h-8 items-center gap-1.5 rounded-full bg-control px-3.5 text-[13px] text-ink shadow-[0_0_0_0.5px_var(--line)] transition-[background-color,transform] duration-150 hover:bg-control-hover active:scale-[0.97]',
            open && 'bg-control-hover',
          )}
        >
          {label ? <span className="font-medium">{label}</span> : <span className="text-ink-2">No label</span>}
          <span className="text-ink-3">·</span>
          {others > 0 ? `Switch account (${others + 1})` : 'Switch account'}
          <motion.svg animate={{ rotate: open ? 180 : 0 }} viewBox="0 0 16 16" className="size-3 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3.5 6l4.5 4.5L12.5 6" />
          </motion.svg>
        </button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
            className="overflow-hidden text-left"
          >
            <div className="pt-3">
              <div className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-field shadow-[0_0_0_1px_var(--line)]">
                {list.map((a) => {
                  const current = a.id === currentId
                  return (
                    <div key={a.id}>
                      <AccountRow
                        account={a}
                        onClick={current ? undefined : () => use(a)}
                        trailing={
                          <span className="flex shrink-0 items-center gap-1">
                            {busy === a.id && <span className="size-4 animate-spin rounded-full border-2 border-ink-3/30 border-t-ink-2" aria-label="Switching" />}
                            {current && (
                              <svg viewBox="0 0 16 16" className="size-4 text-accent" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-label="In use">
                                <path d="M3.5 8.5l3 3 6-7" />
                              </svg>
                            )}
                            <button
                              type="button"
                              aria-expanded={editing === a.id}
                              aria-label={`Edit ${a.name}${a.label ? ` (${a.label})` : ''}`}
                              onClick={() => setEditing((e) => (e === a.id ? null : a.id))}
                              className="rounded-full px-2.5 py-1 text-[12px] text-accent transition-colors hover:bg-control-hover"
                            >
                              {editing === a.id ? 'Done' : 'Edit'}
                            </button>
                          </span>
                        }
                      />
                      <AnimatePresence initial={false}>
                        {editing === a.id && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
                            className="overflow-hidden"
                          >
                            <LabelEditor
                              account={a}
                              current={current}
                              onLabel={(l) => setLabel(a.id, l, currentId)}
                              onRemove={async () => {
                                setEditing(null)
                                await removeAccount(a.id)
                                toast(`${a.name} removed from this device`)
                              }}
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )
                })}
                <button
                  type="button"
                  onClick={() => startAddingAccount()}
                  className="flex min-h-14 w-full items-center gap-3 px-4 text-left text-[15px] text-accent hover:bg-control-hover"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-control">
                    <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                      <path d="M8 3v10M3 8h10" />
                    </svg>
                  </span>
                  Add another account
                </button>
              </div>
              <p className="mt-2 px-1 text-[12px] text-ink-3">
                Use another account that’s already on a Taskie team, like your personal and work ones. Accounts stay signed in on this device only.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function LabelEditor({
  account,
  current,
  onLabel,
  onRemove,
}: {
  account: SavedAccount
  current: boolean
  onLabel: (label: string | undefined) => void
  onRemove: () => void
}) {
  const preset = (LABEL_PRESETS as readonly string[]).includes(account.label ?? '')
  const [custom, setCustom] = useState(!preset && account.label ? account.label : '')
  const [typing, setTyping] = useState(!preset && !!account.label)

  const choice = (text: string, active: boolean, onClick: () => void) => (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={clsx(
        'h-8 rounded-full px-3.5 text-[13px] transition-[background-color,color,transform] duration-150 active:scale-[0.97]',
        active ? 'bg-accent font-medium text-white' : 'bg-control text-ink hover:bg-control-hover',
      )}
    >
      {text}
    </button>
  )

  return (
    <div className="px-4 pt-1 pb-3">
      <p className="mb-2 text-[12px] text-ink-2">Label</p>
      <div role="radiogroup" aria-label={`Label for ${account.name}`} className="flex flex-wrap gap-1.5">
        {choice('None', !account.label && !typing, () => {
          setTyping(false)
          onLabel(undefined)
        })}
        {LABEL_PRESETS.map((p) =>
          choice(p, account.label === p && !typing, () => {
            setTyping(false)
            onLabel(p)
          }),
        )}
        {choice('Custom…', typing, () => setTyping(true))}
      </div>
      {typing && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (custom.trim()) onLabel(custom)
          }}
        >
          <input
            autoFocus
            aria-label="Custom label"
            placeholder="e.g. Freelance, Club, Family"
            value={custom}
            maxLength={MAX_LABEL}
            onChange={(e) => setCustom(e.target.value)}
            onBlur={() => custom.trim() && onLabel(custom)}
            className="h-9 min-w-0 flex-1 rounded-xl bg-control px-3 text-[14px] outline-none placeholder:text-ink-3 focus:shadow-[0_0_0_2px_var(--accent)]"
          />
          <button type="submit" disabled={!custom.trim()} className="h-9 shrink-0 rounded-xl bg-fab px-3.5 text-[13px] text-fab-ink active:scale-[0.97] disabled:opacity-40">
            Set
          </button>
        </form>
      )}
      {!current && (
        <button type="button" onClick={onRemove} className="mt-3 text-[13px] text-[var(--p-high)] hover:underline">
          Remove from this device
        </button>
      )}
    </div>
  )
}
