import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { useAccount } from '../lib/account'
import type { Member } from '../types'
import { applyAppearance, savedAppearance, type Appearance, type BackgroundPref, type ThemePref } from '../lib/theme'
import { supabase } from '../lib/supabase'
import { SHORTCUTS } from '../lib/shortcuts'
import { Avatar } from './Avatar'
import { RevealButton, useReveal } from './RevealButton'
import { AccountSwitcher } from './AccountSwitcher'
import { useSavedAccounts } from '../lib/accounts'
import { CloseButton } from './Sheet'
import { copyText, toast } from './Toaster'

const MIN_PASSWORD = 8

/** Center-crop and shrink a photo to a small square JPEG so it fits in storage. */
async function toAvatar(file: File, size = 256): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.85)
}

export function SettingsPanel({
  onClose,
  appearance,
  onAppearance,
  onReplayTour,
  onOpenOwner,
}: {
  onClose: () => void
  /** The saved appearance */
  appearance: Appearance
  onAppearance: (a: Appearance) => void
  /** Close Settings and play the tutorial again (it comes back here for the Settings part) */
  onReplayTour: () => void
  /** Present only for the Taskie owner */
  onOpenOwner?: () => void
}) {
  const account = useAccount()
  const { me, isAdmin, company: org } = account
  const myLabel = useSavedAccounts().find((a) => a.id === me.id)?.label

  const [name, setName] = useState(me.name)
  const [avatar, setAvatar] = useState<string | undefined>(me.avatar)
  const [company, setCompany] = useState(org.name)
  const [photoError, setPhotoError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const fileId = useId()

  const trimmedName = name.trim()
  const profileChanged = trimmedName !== me.name || avatar !== me.avatar
  const orgChanged = isAdmin && company.trim() !== org.name
  const valid = trimmedName.length > 0 && (!isAdmin || company.trim().length > 0)
  // Appearance previews live, but only sticks once saved.
  const [look, setLook] = useState<Appearance>(appearance)
  const lookChanged = look.theme !== appearance.theme || look.background !== appearance.background
  useEffect(() => applyAppearance(look), [look])
  // Closed without saving → back to the saved look.
  useEffect(() => () => applyAppearance(savedAppearance()), [])
  const dirty = profileChanged || orgChanged || lookChanged

  const pickPhoto = async (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return setPhotoError('Please choose an image file.')
    try {
      setAvatar(await toAvatar(file))
      setPhotoError('')
    } catch {
      setPhotoError('Couldn’t read that image. Try a JPG or PNG.')
    } finally {
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  const save = async () => {
    if (!valid || !dirty || saving) return
    setSaving(true)
    setSaveError('')
    try {
      if (profileChanged) await account.updateMe({ name: trimmedName, avatar })
      if (orgChanged) await account.renameCompany(company.trim())
      if (lookChanged) {
        onAppearance(look) // this device, right away
        // …and the account, so it comes back after signing out or on another device.
        const { error } = await supabase.auth.updateUser({ data: { appearance: look } })
        if (error) toast('Appearance saved on this device only')
      }
      toast('Settings saved')
      onClose()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Couldn’t save settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="px-5 pt-4 md:px-9 md:pt-7">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id="task-sheet-title" className="text-[20px] font-medium tracking-[-0.01em]">
          Settings
        </h2>
        <CloseButton onClick={onClose} />
      </div>

      {/* Photo + identity */}
      <div className="flex flex-col items-center pb-2 text-center">
        <div className="relative" data-tour="s-photo">
          <motion.div key={avatar ?? 'none'} initial={{ opacity: 0.4, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
            <Avatar member={{ ...me, name: trimmedName || me.name, avatar }} size={96} />
          </motion.div>
          <label
            htmlFor={fileId}
            title="Change photo"
            className="absolute right-0 bottom-0 grid size-8 cursor-pointer place-items-center rounded-full bg-fab text-fab-ink shadow-md ring-2 ring-[var(--sheet)] transition-transform active:scale-90"
          >
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
              <path d="M3 7a1.5 1.5 0 0 1 1.5-1.5h2l1.2-2h4.6l1.2 2h2A1.5 1.5 0 0 1 17 7v7.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5V7z" />
              <circle cx="10" cy="10.5" r="3" />
            </svg>
          </label>
        </div>
        <input
          id={fileId}
          ref={fileRef}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="Change profile photo"
          onChange={(e) => pickPhoto(e.target.files?.[0])}
        />
        <div className="mt-2 flex gap-3 text-[14px]">
          <label htmlFor={fileId} className="cursor-pointer text-accent hover:underline">
            {avatar ? 'Change photo' : 'Add photo'}
          </label>
          {avatar && (
            <button type="button" onClick={() => setAvatar(undefined)} className="text-[var(--p-high)] hover:underline">
              Remove
            </button>
          )}
        </div>
        {photoError && <p className="mt-1 text-[12px] text-[var(--p-high)]">{photoError}</p>}
        <p className="mt-3 text-[19px] font-semibold">{trimmedName || me.name}</p>
        <p className="text-[14px] text-ink-2">{account.email}</p>
        <span className="mt-1.5 rounded-full bg-control px-2.5 py-0.5 text-[12px] font-medium text-ink-2">
          {isAdmin ? 'Admin' : 'Teammate'}
        </span>
        <AccountSwitcher currentId={me.id} label={myLabel} />
      </div>

      <Section title="Profile" tour="s-profile">
        <Group>
          <InputRow label="Username" value={name} onChange={setName} autoComplete="username" maxLength={40} />
        </Group>
      </Section>

      <Section
        title="Organization"
        tour="s-org"
        footer={isAdmin ? 'Shown under the welcome message for everyone in your company.' : 'Only an admin can change these.'}
      >
        <Group>
          {isAdmin ? (
            <InputRow label="Company name" value={company} onChange={setCompany} maxLength={80} />
          ) : (
            <>
              <LockedRow label="Company name" value={org.name} />
              <LockedRow label="Department" value={account.departmentName(me.departmentId)} />
            </>
          )}
        </Group>
      </Section>

      {isAdmin && <DepartmentsSection />}

      <Section title="Appearance" tour="s-appearance" footer={lookChanged ? 'Press Save to keep this look. It stays after you sign out.' : 'Saved to your account. It stays after you sign out.'}>
        <ThemeSwitch value={look.theme} onChange={(theme) => setLook((l) => ({ ...l, theme }))} />
        <p className="mt-4 mb-2 px-1 text-[13px] text-ink-2">Background</p>
        <BackgroundPicker value={look.background} onChange={(background) => setLook((l) => ({ ...l, background }))} />
      </Section>

      <ShortcutsSection />

      <Section title="Help" tour="s-help">
        <Group>
          <button
            type="button"
            onClick={onReplayTour}
            className="flex min-h-11 w-full items-center justify-between px-4 text-left text-[15px] hover:bg-control-hover"
          >
            Show the tutorial again
            <svg viewBox="0 0 16 16" className="size-3.5 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M6 3.5 10.5 8 6 12.5" />
            </svg>
          </button>
        </Group>
      </Section>

      <PasswordSection />

      {isAdmin && <TeamSection />}

      {onOpenOwner && (
        <Section title="Taskie owner" tour="s-owner" footer="Only you see this. Manage companies and their admins; task contents stay private to each company.">
          <Group>
            <button
              type="button"
              onClick={onOpenOwner}
              className="flex min-h-11 w-full items-center justify-between px-4 text-left text-[15px] hover:bg-control-hover"
            >
              Owner dashboard
              <svg viewBox="0 0 16 16" className="size-3.5 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M6 3.5 10.5 8 6 12.5" />
              </svg>
            </button>
          </Group>
        </Section>
      )}

      <Section title="Account">
        <Group>
          <button
            type="button"
            onClick={() => account.signOut()}
            className="flex min-h-11 w-full items-center px-4 text-left text-[15px] text-[var(--p-high)] hover:bg-control-hover"
          >
            Sign out
          </button>
        </Group>
      </Section>

      {saveError && <p className="mt-4 px-1 text-[13px] text-[var(--p-high)]">{saveError}</p>}

      {/* Footer */}
      <div data-tour="s-save" className="sticky bottom-0 -mx-5 mt-6 flex gap-2.5 border-t border-[var(--line)] bg-[var(--sheet)] px-5 py-3 backdrop-blur-xl md:-mx-9 md:justify-end md:px-9 md:py-5">
        <button
          type="button"
          onClick={onClose}
          className="h-11 flex-1 rounded-xl bg-control text-[15px] text-ink transition-[background-color,transform] hover:bg-control-hover active:scale-[0.97] md:w-40 md:flex-none"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!dirty || !valid || saving}
          className="h-11 flex-1 rounded-xl bg-fab text-[15px] text-fab-ink transition-[opacity,transform] active:scale-[0.97] disabled:opacity-40 md:w-40 md:flex-none"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  )
}

function PasswordSection() {
  const { changePassword, hasPassword } = useAccount()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const problem = hasPassword && !current
    ? 'Enter your current password.'
    : next.length < MIN_PASSWORD
      ? `New password must be at least ${MIN_PASSWORD} characters.`
      : next === current
        ? 'New password must be different from the current one.'
        : next !== confirm
          ? 'New passwords don’t match.'
          : null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (problem) return setMessage({ tone: 'error', text: problem })
    setBusy(true)
    try {
      await changePassword(current, next)
      setMessage({ tone: 'ok', text: 'Password updated.' })
      toast('Password updated')
      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (err) {
      setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'Couldn’t update password.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section
      title="Password"
      tour="s-password"
      footer={hasPassword ? undefined : 'You sign in with Google. Set a password to also sign in with your email.'}
    >
      <form onSubmit={submit}>
        <Group>
          {hasPassword && (
            <InputRow label="Current" type="password" value={current} onChange={setCurrent} autoComplete="current-password" placeholder="Required" />
          )}
          <InputRow label="New" type="password" value={next} onChange={setNext} autoComplete="new-password" placeholder={`${MIN_PASSWORD}+ characters`} />
          <InputRow label="Confirm" type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" placeholder="Repeat new password" />
        </Group>
        <AnimatePresence mode="wait">
          {message && (
            <motion.p
              key={message.text}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              role="status"
              className={clsx(
                'mt-2 px-1 text-[13px]',
                message.tone === 'error' && 'text-[var(--p-high)]',
                message.tone === 'ok' && 'text-[var(--p-low)]',
              )}
            >
              {message.text}
            </motion.p>
          )}
        </AnimatePresence>
        <button
          type="submit"
          disabled={busy || (hasPassword && !current) || !next || !confirm}
          className="mt-2.5 h-10 rounded-xl bg-control px-4 text-[14px] text-ink transition-[background-color,transform,opacity] hover:bg-control-hover active:scale-[0.97] disabled:opacity-40"
        >
          {busy ? 'Updating…' : hasPassword ? 'Update password' : 'Set password'}
        </button>
      </form>
    </Section>
  )
}

/** Admins: add, rename and delete departments (a department with tasks can't be deleted). */
function DepartmentsSection() {
  const { departments, members, addDepartment, renameDepartment, deleteDepartment } = useAccount()
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [error, setError] = useState('')

  const run = async (fn: () => Promise<void>, done?: string) => {
    setError('')
    try {
      await fn()
      if (done) toast(done)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    }
  }

  const add = (e: FormEvent) => {
    e.preventDefault()
    const name = draft.trim()
    if (!name) return
    run(async () => {
      await addDepartment(name)
      setDraft('')
    }, `${name} added`)
  }

  return (
    <Section title="Departments" tour="s-departments" footer="Each department has its own board. Teammates see only their department.">
      <Group>
        {departments.map((d) => {
          const people = members.filter((m) => m.departmentId === d.id).length
          return (
            <div key={d.id} className="flex min-h-12 items-center gap-3 px-4 py-2 text-[15px]">
              {editing?.id === d.id ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const name = editing.name.trim()
                    if (!name) return
                    run(async () => {
                      await renameDepartment(d.id, name)
                      setEditing(null)
                    }, 'Department renamed')
                  }}
                >
                  <input
                    autoFocus
                    aria-label="Department name"
                    value={editing.name}
                    maxLength={80}
                    onChange={(e) => setEditing({ id: d.id, name: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation()
                        setEditing(null)
                      }
                    }}
                    className="min-w-0 flex-1 rounded-lg bg-control px-2 py-1 outline-none focus:shadow-[0_0_0_2px_var(--accent)]"
                  />
                  <button type="submit" className="text-[13px] font-medium text-accent">
                    Save
                  </button>
                  <button type="button" onClick={() => setEditing(null)} className="text-[13px] text-ink-2">
                    Cancel
                  </button>
                </form>
              ) : confirmDelete === d.id ? (
                <>
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">Delete {d.name}?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(null)
                      run(() => deleteDepartment(d.id), `${d.name} deleted`)
                    }}
                    className="text-[13px] font-medium text-[var(--p-high)]"
                  >
                    Delete
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(null)} className="text-[13px] text-ink-2">
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1 truncate">{d.name}</span>
                  <span className="shrink-0 text-[12px] text-ink-3 tabular-nums">
                    {people} {people === 1 ? 'person' : 'people'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditing({ id: d.id, name: d.name })}
                    className="rounded-full px-2 py-1 text-[12px] text-accent hover:bg-control-hover"
                  >
                    Rename
                  </button>
                  {departments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(d.id)}
                      className="rounded-full px-2 py-1 text-[12px] text-[var(--p-high)] hover:bg-control-hover"
                    >
                      Delete
                    </button>
                  )}
                </>
              )}
            </div>
          )
        })}
      </Group>
      <form onSubmit={add} className="mt-2.5 flex gap-2">
        <input
          aria-label="New department name"
          placeholder="New department, e.g. Marketing"
          value={draft}
          maxLength={80}
          onChange={(e) => setDraft(e.target.value)}
          className="h-10 min-w-0 flex-1 rounded-xl bg-field px-3 text-[14px] shadow-[0_0_0_1px_var(--line)] outline-none placeholder:text-ink-3 focus:shadow-[0_0_0_2px_var(--accent)]"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          className="h-10 shrink-0 rounded-xl bg-control px-4 text-[14px] text-ink transition-[background-color,transform,opacity] hover:bg-control-hover active:scale-[0.97] disabled:opacity-40"
        >
          Add
        </button>
      </form>
      {error && <p className="mt-2 px-1 text-[13px] text-[var(--p-high)]">{error}</p>}
    </Section>
  )
}

function TeamSection() {
  const { members, me, createMember, resetMemberPassword, removeMember, setRole, departments, setMemberDepartment } = useAccount()
  const [name, setName] = useState('')
  const [newDept, setNewDept] = useState(me.departmentId ?? departments[0]?.id ?? '')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  /** One-time credentials to hand over to a teammate */
  const [issued, setIssued] = useState<{ name: string; email: string; password: string; reset?: boolean } | null>(null)
  const [confirm, setConfirm] = useState<{ id: string; kind: 'reset' | 'remove' } | null>(null)

  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await createMember(name.trim(), email.trim(), newDept)
      setIssued({ name: res.name, email: res.email, password: res.tempPassword })
      setName('')
      setEmail('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t add teammate.')
    } finally {
      setBusy(false)
    }
  }

  const reset = async (m: Member) => {
    setConfirm(null)
    setError('')
    try {
      const res = await resetMemberPassword(m.id)
      setIssued({ name: m.name, email: m.email ?? '', password: res.tempPassword, reset: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t reset password.')
    }
  }

  const remove = async (m: Member) => {
    setConfirm(null)
    setError('')
    try {
      await removeMember(m.id)
      toast(`${m.name} was removed`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t remove teammate.')
    }
  }

  const toggleRole = async (m: Member) => {
    try {
      await setRole(m.id, m.role === 'admin' ? 'member' : 'admin')
      toast(`${m.name} is now ${m.role === 'admin' ? 'a teammate' : 'an admin'}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t change role.')
    }
  }

  const copyCredentials = async () => {
    if (!issued) return
    const text = `Taskie: ${location.origin}\nEmail: ${issued.email}\nTemporary password: ${issued.password}\n(Change it in Settings after signing in.)`
    toast((await copyText(text)) ? 'Sign-in details copied' : 'Couldn’t copy')
  }

  return (
    <Section title="Team" footer="Only admins see this. Teammates sign in with the email and temporary password you give them, then change it in Settings.">
      <Group tour="s-team">
        {members.map((m) => (
          <div key={m.id} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
            <Avatar member={m} size={32} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px]">
                {m.name} {m.id === me.id && <span className="text-ink-3">(You)</span>}
              </p>
              <p className="truncate text-[12px] text-ink-3">{m.email}</p>
              {departments.length > 1 && m.id !== me.id && (
                <select
                  aria-label={`${m.name}’s department`}
                  value={m.departmentId ?? ''}
                  onChange={async (e) => {
                    try {
                      await setMemberDepartment(m.id, e.target.value)
                      toast(`${m.name} moved to ${departments.find((d) => d.id === e.target.value)?.name}`)
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Couldn’t change the department.')
                    }
                  }}
                  className="mt-1 max-w-full cursor-pointer truncate rounded-md bg-control px-1.5 py-0.5 text-[12px] text-ink-2 outline-none hover:bg-control-hover"
                >
                  {!m.departmentId && <option value="">No department</option>}
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {m.id === me.id ? (
              <span className="text-[13px] text-ink-2">Admin</span>
            ) : confirm?.id === m.id ? (
              <span className="flex w-full shrink-0 items-center justify-end gap-3 text-[13px] sm:w-auto">
                <span className="text-ink-2">
                  {confirm.kind === 'remove' ? `Remove ${m.name}? Their tasks stay, unassigned.` : 'Issue a new temporary password?'}
                </span>
                <button
                  type="button"
                  onClick={() => (confirm.kind === 'remove' ? remove(m) : reset(m))}
                  className="font-medium text-[var(--p-high)] hover:underline"
                >
                  {confirm.kind === 'remove' ? 'Remove' : 'Reset'}
                </button>
                <button type="button" onClick={() => setConfirm(null)} className="text-ink-2 hover:underline">
                  Cancel
                </button>
              </span>
            ) : (
              <span className="flex w-full shrink-0 items-center justify-end gap-1 sm:w-auto">
                <button
                  type="button"
                  onClick={() => toggleRole(m)}
                  title={m.role === 'admin' ? 'Make teammate' : 'Make admin'}
                  className="rounded-full bg-control px-2.5 py-1 text-[12px] text-ink-2 transition-colors hover:bg-control-hover hover:text-ink"
                >
                  {m.role === 'admin' ? 'Admin' : 'Teammate'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm({ id: m.id, kind: 'reset' })}
                  className="rounded-full px-2.5 py-1 text-[12px] text-accent transition-colors hover:bg-control-hover"
                >
                  Reset password
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm({ id: m.id, kind: 'remove' })}
                  className="rounded-full px-2.5 py-1 text-[12px] text-[var(--p-high)] transition-colors hover:bg-control-hover"
                >
                  Remove
                </button>
              </span>
            )}
          </div>
        ))}
      </Group>

      <AnimatePresence>
        {issued && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-3 rounded-2xl bg-[color-mix(in_srgb,var(--p-low)_12%,transparent)] p-4 text-[14px]">
              <p className="font-medium">
                {issued.reset ? `New temporary password for ${issued.name}` : `${issued.name} has been added`}
              </p>
              <p className="mt-2 text-ink-2">
                Email: <span className="text-ink">{issued.email}</span>
              </p>
              <p className="text-ink-2">
                Temporary password: <code className="rounded bg-field px-1.5 py-0.5 text-ink select-all">{issued.password}</code>
              </p>
              <p className="mt-2 text-[12px] text-ink-2">Share it privately. It won’t be shown again.</p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={copyCredentials} className="rounded-full bg-fab px-3 py-1.5 text-[13px] text-fab-ink active:scale-95">
                  Copy sign-in details
                </button>
                <button type="button" onClick={() => setIssued(null)} className="rounded-full px-3 py-1.5 text-[13px] text-ink-2 hover:bg-control-hover">
                  Done
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <form onSubmit={add} className="mt-3" data-tour="s-add">
        <Group>
          <InputRow label="Name" value={name} onChange={setName} maxLength={40} placeholder="Teammate’s name" />
          <InputRow label="Email" type="email" value={email} onChange={setEmail} autoComplete="off" placeholder="name@company.com" />
          {departments.length > 1 && (
            <label className="flex min-h-11 items-center gap-4 px-4">
              <span className="w-32 shrink-0 text-[15px] text-ink-2">Department</span>
              <select
                value={newDept}
                onChange={(e) => setNewDept(e.target.value)}
                className="min-w-0 flex-1 cursor-pointer bg-transparent py-2.5 text-right text-[15px] text-ink outline-none"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Group>
        {error && <p className="mt-2 px-1 text-[13px] text-[var(--p-high)]">{error}</p>}
        <button
          type="submit"
          disabled={busy || !name.trim() || !email.trim()}
          className="mt-2.5 h-10 rounded-xl bg-control px-4 text-[14px] text-ink transition-[background-color,transform,opacity] hover:bg-control-hover active:scale-[0.97] disabled:opacity-40"
        >
          {busy ? 'Adding…' : 'Add teammate'}
        </button>
      </form>
    </Section>
  )
}

// ---------- building blocks (iOS Settings style) ----------

function Section({ title, footer, tour, children }: { title: string; footer?: string; tour?: string; children: ReactNode }) {
  return (
    <section className="mt-6" data-tour={tour}>
      <h3 className="mb-2 px-1 text-[12px] font-medium tracking-wide text-ink-2 uppercase">{title}</h3>
      {children}
      {footer && <p className="mt-2 px-1 text-[12px] text-ink-3">{footer}</p>}
    </section>
  )
}

function Group({ tour, children }: { tour?: string; children: ReactNode }) {
  return (
    <div data-tour={tour} className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-field shadow-[0_0_0_1px_var(--line)]">
      {children}
    </div>
  )
}

function InputRow({
  label,
  value,
  onChange,
  type = 'text',
  ...rest
}: {
  label: string
  value: string
  onChange: (v: string) => void
  type?: string
  autoComplete?: string
  placeholder?: string
  maxLength?: number
}) {
  const id = useId()
  const isPassword = type === 'password'
  const reveal = useReveal()
  return (
    <div className={clsx('flex min-h-11 items-center gap-4 px-4 focus-within:bg-control/50', isPassword && 'pr-1.5')}>
      <label htmlFor={id} className="w-32 shrink-0 text-[15px] text-ink-2">
        {label}
      </label>
      <input
        id={id}
        type={isPassword ? reveal.type : type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 bg-transparent py-2.5 text-right text-[15px] text-ink outline-none placeholder:text-ink-3"
        {...(isPassword ? { spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off' } : {})}
        {...rest}
      />
      {isPassword && <RevealButton shown={reveal.shown} onToggle={reveal.toggle} />}
    </div>
  )
}

function LockedRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-h-11 items-center gap-4 px-4 py-2.5 text-[15px]" title="Only an admin can change this">
      <span className="w-32 shrink-0 text-ink-2">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-ink-2">{value}</span>
      <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 text-ink-3" fill="none" stroke="currentColor" strokeWidth="1.5" aria-label="Locked">
        <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
        <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
      </svg>
    </div>
  )
}

const THEMES: { id: ThemePref; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
]

const BACKGROUNDS: { id: BackgroundPref; label: string; preview?: React.CSSProperties }[] = [
  { id: 'blank', label: 'Blank' },
  {
    id: 'grid',
    label: 'Grid',
    preview: {
      backgroundImage:
        'linear-gradient(var(--pattern-line) 1px, transparent 1px), linear-gradient(90deg, var(--pattern-line) 1px, transparent 1px)',
      backgroundSize: '12px 12px',
    },
  },
  {
    id: 'dotted',
    label: 'Dotted',
    preview: { backgroundImage: 'radial-gradient(var(--pattern-dot) 1px, transparent 1.3px)', backgroundSize: '10px 10px' },
  },
]

/** Keyboard shortcuts, grouped (Mac shows ⌘, others Ctrl). */
function ShortcutsSection() {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)
  return (
    <Section title="Keyboard shortcuts" tour="s-shortcuts" footer="Single-letter shortcuts work when you’re not typing in a box.">
      <Group>
        {SHORTCUTS.map((s) => (
          <div key={s.label} className="flex min-h-11 items-center justify-between gap-4 px-4 py-2 text-[15px]">
            <span className="min-w-0 text-ink">{s.label}</span>
            <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
              {s.keys.map((combo, i) => (
                <Fragment key={i}>
                  {i > 0 && <span className="px-0.5 text-[12px] text-ink-3">or</span>}
                  {combo.map((k) => (
                    <kbd
                      key={k}
                      className="min-w-6 rounded-md bg-control px-1.5 py-0.5 text-center font-sans text-[12px] text-ink-2 shadow-[inset_0_-1px_0_var(--line),0_0_0_0.5px_var(--line)]"
                    >
                      {k === 'Mod' ? (mac ? '⌘' : 'Ctrl') : k}
                    </kbd>
                  ))}
                </Fragment>
              ))}
            </span>
          </div>
        ))}
      </Group>
    </Section>
  )
}

/** Background pattern behind the board. */
function BackgroundPicker({ value: bg, onChange: setBg }: { value: BackgroundPref; onChange: (b: BackgroundPref) => void }) {
  return (
    <div role="radiogroup" aria-label="Background" className="grid grid-cols-3 gap-2.5">
      {BACKGROUNDS.map((b) => (
        <button
          key={b.id}
          type="button"
          role="radio"
          aria-checked={bg === b.id}
          onClick={() => setBg(b.id)}
          className="group flex flex-col items-center gap-1.5 outline-none"
        >
          <span
            className={clsx(
              'relative block h-16 w-full overflow-hidden rounded-xl bg-[var(--bg)] transition-[box-shadow,transform] duration-200 group-active:scale-[0.97]',
              bg === b.id ? 'shadow-[0_0_0_2px_var(--accent)]' : 'shadow-[0_0_0_1px_var(--line)] group-hover:shadow-[0_0_0_1px_var(--ink-3)]',
            )}
            style={b.preview}
          >
            {/* tiny column + card, so the preview reads as the board */}
            <span className="absolute top-2.5 left-3 h-9 w-7 rounded-md bg-column" />
            <span className="absolute top-2.5 left-11 h-9 w-7 rounded-md bg-column" />
            <span className="absolute top-3.5 left-[14px] h-2.5 w-5 rounded-[3px] bg-card shadow-sm" />
          </span>
          <span className={clsx('text-[13px] transition-colors', bg === b.id ? 'text-ink' : 'text-ink-2')}>{b.label}</span>
        </button>
      ))}
    </div>
  )
}

function ThemeSwitch({ value, onChange }: { value: ThemePref; onChange: (t: ThemePref) => void }) {
  return (
    <div role="radiogroup" aria-label="Appearance" className="flex h-10 rounded-xl bg-control p-0.5 shadow-[0_0_0_0.5px_var(--line)]">
      {THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={value === t.id}
          onClick={() => onChange(t.id)}
          className={clsx('relative flex-1 rounded-[10px] text-[14px] transition-colors', value === t.id ? 'text-ink' : 'text-ink-2 hover:text-ink')}
        >
          {value === t.id && (
            <motion.span
              layoutId="theme-pill"
              className="absolute inset-0 rounded-[10px] bg-[var(--card)] shadow-[0_1px_3px_rgba(0,0,0,0.12),0_0_0_0.5px_var(--line)]"
              transition={{ type: 'spring', stiffness: 500, damping: 38 }}
            />
          )}
          <span className="relative">{t.label}</span>
        </button>
      ))}
    </div>
  )
}
