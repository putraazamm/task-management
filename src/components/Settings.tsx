import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { NotConnectedError, useAccount } from '../lib/account'
import type { ThemePref } from '../lib/theme'
import { Avatar } from './Avatar'
import { CloseButton } from './Sheet'
import { toast } from './Toaster'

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
  theme,
  onTheme,
}: {
  onClose: () => void
  theme: ThemePref
  onTheme: (t: ThemePref) => void
}) {
  const account = useAccount()
  const { me, isAdmin, org } = account

  const [name, setName] = useState(me.name)
  const [avatar, setAvatar] = useState<string | undefined>(me.avatar)
  const [company, setCompany] = useState(org.company)
  const [department, setDepartment] = useState(org.department)
  const [photoError, setPhotoError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const fileId = useId()

  const trimmedName = name.trim()
  const profileChanged = trimmedName !== me.name || avatar !== me.avatar
  const orgChanged = isAdmin && (company.trim() !== org.company || department.trim() !== org.department)
  const valid = trimmedName.length > 0 && (!isAdmin || (company.trim() && department.trim()))
  const dirty = profileChanged || orgChanged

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

  const save = () => {
    if (!valid || !dirty) return
    if (profileChanged) account.updateMe({ name: trimmedName, avatar })
    if (orgChanged) account.updateOrg({ company: company.trim(), department: department.trim() })
    toast('Settings saved')
    onClose()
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
        <div className="relative">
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
        <span className="mt-1 rounded-full bg-control px-2.5 py-0.5 text-[12px] font-medium text-ink-2">
          {isAdmin ? 'Admin' : 'Teammate'}
        </span>
      </div>

      <Section title="Profile">
        <Group>
          <InputRow label="Username" value={name} onChange={setName} autoComplete="username" maxLength={40} />
        </Group>
      </Section>

      <Section
        title="Organization"
        footer={isAdmin ? 'Shown under the welcome message for everyone on the team.' : 'Only an admin can change these.'}
      >
        <Group>
          {isAdmin ? (
            <>
              <InputRow label="Company name" value={company} onChange={setCompany} maxLength={80} />
              <InputRow label="Department team" value={department} onChange={setDepartment} maxLength={80} />
            </>
          ) : (
            <>
              <LockedRow label="Company name" value={org.company} />
              <LockedRow label="Department team" value={org.department} />
            </>
          )}
        </Group>
      </Section>

      <Section title="Appearance">
        <ThemeSwitch value={theme} onChange={onTheme} />
      </Section>

      <PasswordSection />

      {import.meta.env.DEV && (
        <Section title="Developer preview" footer="Only visible while developing. Roles will come from real accounts once login is connected.">
          <Group>
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 px-4 py-2 text-[15px]">
              <span>Preview as teammate (no admin rights)</span>
              <Toggle checked={!isAdmin} onChange={(on) => account.setMyRole(on ? 'member' : 'admin')} />
            </label>
          </Group>
        </Section>
      )}

      {/* Footer */}
      <div className="sticky bottom-0 -mx-5 mt-6 flex gap-2.5 border-t border-[var(--line)] bg-[var(--sheet)] px-5 py-3 backdrop-blur-xl md:-mx-9 md:justify-end md:px-9 md:py-5">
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
          disabled={!dirty || !valid}
          className="h-11 flex-1 rounded-xl bg-fab text-[15px] text-fab-ink transition-[opacity,transform] active:scale-[0.97] disabled:opacity-40 md:w-40 md:flex-none"
        >
          Save
        </button>
      </div>
    </div>
  )
}

function PasswordSection() {
  const { changePassword } = useAccount()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState<{ tone: 'error' | 'info' | 'ok'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const problem = !current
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
      setCurrent('')
      setNext('')
      setConfirm('')
    } catch (err) {
      setMessage({
        tone: err instanceof NotConnectedError ? 'info' : 'error',
        text: err instanceof Error ? err.message : 'Couldn’t update password.',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section title="Password">
      <form onSubmit={submit}>
        <Group>
          <InputRow label="Current" type="password" value={current} onChange={setCurrent} autoComplete="current-password" placeholder="Required" />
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
                message.tone === 'info' && 'text-ink-2',
                message.tone === 'ok' && 'text-[var(--p-low)]',
              )}
            >
              {message.text}
            </motion.p>
          )}
        </AnimatePresence>
        <button
          type="submit"
          disabled={busy || !current || !next || !confirm}
          className="mt-2.5 h-10 rounded-xl bg-control px-4 text-[14px] text-ink transition-[background-color,transform,opacity] hover:bg-control-hover active:scale-[0.97] disabled:opacity-40"
        >
          Update password
        </button>
      </form>
    </Section>
  )
}

// ---------- building blocks (iOS Settings style) ----------

function Section({ title, footer, children }: { title: string; footer?: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2 px-1 text-[12px] font-medium tracking-wide text-ink-2 uppercase">{title}</h3>
      {children}
      {footer && <p className="mt-2 px-1 text-[12px] text-ink-3">{footer}</p>}
    </section>
  )
}

function Group({ children }: { children: ReactNode }) {
  return (
    <div className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-field shadow-[0_0_0_1px_var(--line)]">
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
  return (
    <div className="flex min-h-11 items-center gap-4 px-4 focus-within:bg-control/50">
      <label htmlFor={id} className="w-32 shrink-0 text-[15px] text-ink-2">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 bg-transparent py-2.5 text-right text-[15px] text-ink outline-none placeholder:text-ink-3"
        {...rest}
      />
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

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={clsx('relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200', checked ? 'bg-[var(--p-low)]' : 'bg-ink-3/40')}
    >
      <motion.span
        className="absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow"
        animate={{ x: checked ? 20 : 0 }}
        transition={{ type: 'spring', stiffness: 600, damping: 35 }}
      />
    </button>
  )
}
