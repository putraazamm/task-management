import { useCallback, useEffect, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { supabase } from '../lib/supabase'
import { functionError, useAccount } from '../lib/account'
import { formatSize } from '../lib/attachments'
import { CloseButton } from './Sheet'
import { copyText, toast } from './Toaster'

interface CompanyUsage {
  company_id: string
  name: string
  status: 'active' | 'suspended'
  created_at: string
  departments: number
  members: number
  admins: { id: string; name: string; email: string }[]
  tasks: number
  files: number
  file_bytes: number
  data_bytes: number
}

interface Overview {
  companies: CompanyUsage[]
  totals: { fileBytes: number; files: number; databaseBytes: number }
  limits: { fileBytes: number; databaseBytes: number; liveConnections: number }
}

async function call<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke('platform', { body })
  if (error) throw new Error(await functionError(error, fallback))
  return data as T
}

/**
 * Taskie owner dashboard: companies, their admins and how much they use.
 * Shows counts and storage only, never task contents.
 */
export function OwnerDashboard({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [issued, setIssued] = useState<{ title: string; email: string; password: string } | null>(null)
  const { company: myCompany } = useAccount()

  const load = useCallback(async () => {
    try {
      setData(await call<Overview>({ action: 'list' }, 'Couldn’t load companies.'))
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t load companies.')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const people = data?.companies.reduce((s, c) => s + c.members, 0) ?? 0
  const tasks = data?.companies.reduce((s, c) => s + c.tasks, 0) ?? 0
  const maxFiles = Math.max(1, ...(data?.companies.map((c) => c.file_bytes) ?? [0]))

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-title"
      className="scroll-thin fixed inset-0 z-[45] overflow-y-auto bg-[var(--bg)]"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8, transition: { duration: 0.18 } }}
      transition={{ type: 'spring', stiffness: 320, damping: 32 }}
    >
      <div className="mx-auto max-w-5xl px-4 pt-[max(16px,env(safe-area-inset-top))] pb-16 md:px-8 md:pt-8">
        <header className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[12px] font-medium tracking-[0.08em] text-ink-2 uppercase">Taskie owner</p>
            <h1 id="owner-title" className="mt-0.5 text-[28px] font-semibold tracking-[-0.02em]">
              Companies
            </h1>
            <p className="mt-1 text-[14px] text-ink-2">Usage and admins only. Task contents stay private to each company.</p>
          </div>
          <CloseButton onClick={onClose} />
        </header>

        {error && (
          <p role="alert" className="mt-6 rounded-xl bg-[color-mix(in_srgb,var(--p-high)_10%,transparent)] px-4 py-3 text-[14px] text-[var(--p-high)]">
            {error}{' '}
            <button type="button" onClick={load} className="underline">
              Try again
            </button>
          </p>
        )}

        {/* Totals */}
        <section aria-label="Totals" className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatTile label="Companies" value={data ? String(data.companies.length) : '–'} />
          <StatTile label="People" value={data ? String(people) : '–'} />
          <StatTile label="Tasks" value={data ? String(tasks) : '–'} />
          <StatTile label="Files stored" value={data ? String(data.totals.files) : '–'} />
        </section>

        {data && (
          <section aria-label="Plan usage" className="mt-3 grid gap-3 md:grid-cols-2">
            <Meter label="File storage" used={data.totals.fileBytes} limit={data.limits.fileBytes} />
            <Meter label="Database" used={data.totals.databaseBytes} limit={data.limits.databaseBytes} />
          </section>
        )}

        <RecoveryCodes />

        {/* New company */}
        <div className="mt-8 flex items-center justify-between gap-3">
          <h2 className="text-[19px] font-semibold tracking-[-0.01em]">All companies</h2>
          {!creating && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="h-10 rounded-xl bg-fab px-4 text-[14px] text-fab-ink transition-transform active:scale-[0.97]"
            >
              + New company
            </button>
          )}
        </div>

        <AnimatePresence initial={false}>
          {creating && (
            <NewCompanyForm
              key="new"
              onCancel={() => setCreating(false)}
              onCreated={(res) => {
                setCreating(false)
                setIssued({ title: `${res.companyName} is ready`, email: res.adminEmail, password: res.tempPassword })
                load()
              }}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {issued && <Credentials key="cred" {...issued} onDone={() => setIssued(null)} />}
        </AnimatePresence>

        {/* Company list */}
        <div className="mt-4 space-y-3">
          {!data && !error && <p className="text-[14px] text-ink-3">Loading…</p>}
          {data?.companies.map((c) => (
            <CompanyCard
              key={c.company_id}
              company={c}
              isOwnCompany={c.company_id === myCompany.id}
              maxFiles={maxFiles}
              onChanged={load}
              onIssued={(name, email, password) => setIssued({ title: `New temporary password for ${name}`, email, password })}
            />
          ))}
        </div>

        {data && (
          <p className="mt-6 text-[12px] text-ink-3">
            Free plan limits shared by all companies: {formatSize(data.limits.fileBytes)} files, {formatSize(data.limits.databaseBytes)} database,{' '}
            {data.limits.liveConnections} people online at once. Profile photos are counted under data.
          </p>
        )}
      </div>
    </motion.div>
  )
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-field px-4 py-3 shadow-[0_0_0_1px_var(--line)]">
      <p className="text-[12px] text-ink-2">{label}</p>
      <p className="mt-0.5 text-[26px] leading-tight font-semibold tracking-[-0.02em] text-ink tabular-nums">{value}</p>
    </div>
  )
}

/** Usage against a plan limit; amber + "Near limit" text past 80%. */
function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = Math.min(100, (used / limit) * 100)
  const near = pct >= 80
  return (
    <div className="rounded-2xl bg-field px-4 py-3 shadow-[0_0_0_1px_var(--line)]">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[12px] text-ink-2">{label}</p>
        <p className="text-[13px] text-ink tabular-nums">
          {formatSize(used)} <span className="text-ink-3">of {formatSize(limit)}</span>
          {near && <span className="ml-2 text-[12px] font-medium text-[var(--p-medium)]">Near limit</span>}
        </p>
      </div>
      <div
        role="meter"
        aria-label={`${label} used`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
        aria-valuetext={`${formatSize(used)} of ${formatSize(limit)} (${pct.toFixed(pct < 1 ? 2 : 0)}%)`}
        className="mt-2 h-2 overflow-hidden rounded-full bg-control"
      >
        <motion.div
          className="h-full rounded-full"
          style={{ background: near ? 'var(--p-medium)' : 'var(--accent)', minWidth: used > 0 ? 4 : 0 }}
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ type: 'spring', stiffness: 120, damping: 24 }}
        />
      </div>
    </div>
  )
}

function CompanyCard({
  company: c,
  isOwnCompany,
  maxFiles,
  onChanged,
  onIssued,
}: {
  company: CompanyUsage
  /** You can't suspend the company you belong to */
  isOwnCompany: boolean
  maxFiles: number
  onChanged: () => void
  onIssued: (name: string, email: string, password: string) => void
}) {
  const [confirm, setConfirm] = useState<null | 'status' | string>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const suspended = c.status === 'suspended'

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setBusy(false)
      setConfirm(null)
    }
  }

  const toggleStatus = () =>
    run(async () => {
      await call({ action: 'set_status', companyId: c.company_id, status: suspended ? 'active' : 'suspended' }, 'Couldn’t change status.')
      toast(suspended ? `${c.name} reactivated` : `${c.name} suspended`)
      onChanged()
    })

  const resetAdmin = (a: { id: string; name: string; email: string }) =>
    run(async () => {
      const res = await call<{ tempPassword: string }>({ action: 'reset_admin', userId: a.id }, 'Couldn’t reset password.')
      onIssued(a.name, a.email, res.tempPassword)
    })

  return (
    <motion.article
      layout
      className={clsx('rounded-2xl bg-field p-4 shadow-[0_0_0_1px_var(--line)] md:p-5', suspended && 'opacity-75')}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[17px] font-semibold">{c.name}</h3>
          <p className="mt-0.5 text-[12px] text-ink-3">
            Since {new Date(c.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
        </div>
        <span
          className={clsx(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium',
            suspended ? 'bg-[color-mix(in_srgb,var(--p-high)_12%,transparent)] text-[var(--p-high)]' : 'bg-[color-mix(in_srgb,var(--p-low)_14%,transparent)] text-[var(--p-low)]',
          )}
        >
          <span className="size-1.5 rounded-full bg-current" aria-hidden />
          {suspended ? 'Suspended' : 'Active'}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2 text-center md:grid-cols-5">
        <Fact label="Departments" value={c.departments} />
        <Fact label="People" value={c.members} />
        <Fact label="Tasks" value={c.tasks} />
        <Fact label="Files" value={c.files} />
        <Fact label="Data" value={formatSize(c.data_bytes)} />
      </dl>

      {/* Storage used by this company's files, relative to the biggest company */}
      <div className="mt-3">
        <div className="flex items-baseline justify-between text-[12px]">
          <span className="text-ink-2">File storage</span>
          <span className="text-ink tabular-nums">{formatSize(c.file_bytes)}</span>
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-control" aria-hidden>
          <motion.div
            className="h-full rounded-full bg-accent"
            style={{ minWidth: c.file_bytes > 0 ? 4 : 0 }}
            initial={{ width: 0 }}
            animate={{ width: `${(c.file_bytes / maxFiles) * 100}%` }}
            transition={{ type: 'spring', stiffness: 120, damping: 24 }}
          />
        </div>
      </div>

      <div className="mt-4">
        <p className="text-[12px] font-medium tracking-wide text-ink-2 uppercase">Admins</p>
        <ul className="mt-1.5 divide-y divide-[var(--line)] overflow-hidden rounded-xl bg-[var(--bg)]/40 shadow-[0_0_0_1px_var(--line)]">
          {c.admins.length === 0 && <li className="px-3 py-2 text-[13px] text-ink-3">No admin</li>}
          {c.admins.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[14px]">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{a.name}</span>
                <span className="block truncate text-[12px] text-ink-3">{a.email}</span>
              </span>
              {confirm === a.id ? (
                <span className="flex items-center gap-3 text-[13px]">
                  <span className="text-ink-2">New temporary password?</span>
                  <button type="button" disabled={busy} onClick={() => resetAdmin(a)} className="font-medium text-[var(--p-high)]">
                    Reset
                  </button>
                  <button type="button" onClick={() => setConfirm(null)} className="text-ink-2">
                    Cancel
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirm(a.id)} className="rounded-full px-2.5 py-1 text-[12px] text-accent hover:bg-control-hover">
                  Reset password
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
        {error && <p className="mr-auto text-[13px] text-[var(--p-high)]">{error}</p>}
        {isOwnCompany ? (
          <span className="text-[13px] text-ink-3">Your company</span>
        ) : confirm === 'status' ? (
          <>
            <span className="text-[13px] text-ink-2">
              {suspended ? `Give ${c.name} access again?` : `Suspend ${c.name}? Everyone there loses access until you reactivate it.`}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={toggleStatus}
              className={clsx('h-9 rounded-xl px-3 text-[14px] text-white', suspended ? 'bg-[var(--p-low)]' : 'bg-[var(--p-high)]')}
            >
              {suspended ? 'Reactivate' : 'Suspend'}
            </button>
            <button type="button" onClick={() => setConfirm(null)} className="h-9 rounded-xl px-3 text-[14px] text-ink-2 hover:bg-control-hover">
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirm('status')}
            className={clsx('h-9 rounded-xl px-3 text-[14px] hover:bg-control-hover', suspended ? 'text-[var(--p-low)]' : 'text-[var(--p-high)]')}
          >
            {suspended ? 'Reactivate company' : 'Suspend company'}
          </button>
        )}
      </div>
    </motion.article>
  )
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl bg-control/60 px-2 py-2">
      <dd className="text-[16px] font-semibold text-ink tabular-nums">{value}</dd>
      <dt className="text-[11px] text-ink-2">{label}</dt>
    </div>
  )
}

function NewCompanyForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void
  onCreated: (res: { companyName: string; adminEmail: string; tempPassword: string }) => void
}) {
  const [name, setName] = useState('')
  const [departments, setDepartments] = useState<string[]>([])
  const [deptDraft, setDeptDraft] = useState('')
  const [adminName, setAdminName] = useState('')
  const [adminEmail, setAdminEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const addDept = () => {
    const d = deptDraft.trim()
    setDeptDraft('')
    if (d && !departments.some((x) => x.toLowerCase() === d.toLowerCase())) setDepartments((ds) => [...ds, d])
  }
  const onDeptKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addDept()
    } else if (e.key === 'Backspace' && !deptDraft && departments.length) {
      setDepartments((ds) => ds.slice(0, -1))
    }
  }

  const allDepts = deptDraft.trim() ? [...departments, deptDraft.trim()] : departments
  const valid = name.trim() && allDepts.length > 0 && adminName.trim() && adminEmail.trim()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      const res = await call<{ adminEmail: string; tempPassword: string }>(
        { action: 'create_company', name: name.trim(), departments: allDepts, adminName: adminName.trim(), adminEmail: adminEmail.trim() },
        'Couldn’t create the company.',
      )
      onCreated({ companyName: name.trim(), adminEmail: res.adminEmail, tempPassword: res.tempPassword })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t create the company.')
    } finally {
      setBusy(false)
    }
  }

  const field = 'h-11 w-full rounded-xl bg-[var(--bg)] px-3 text-[15px] shadow-[0_0_0_1px_var(--line)] outline-none placeholder:text-ink-3 focus:shadow-[0_0_0_2px_var(--accent)]'

  return (
    <motion.form
      onSubmit={submit}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ type: 'spring', stiffness: 380, damping: 36 }}
      className="overflow-hidden"
    >
      <div className="mt-4 rounded-2xl bg-field p-4 shadow-[0_0_0_1px_var(--line)] md:p-5">
        <h3 className="text-[17px] font-semibold">New company</h3>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <label className="block md:col-span-2">
            <span className="mb-1 block text-[12px] text-ink-2">Company name</span>
            <input autoFocus required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Sports Sdn Bhd" className={field} />
          </label>
          <div className="md:col-span-2">
            <span className="mb-1 block text-[12px] text-ink-2">Departments</span>
            <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl bg-[var(--bg)] px-2 py-1.5 shadow-[0_0_0_1px_var(--line)] focus-within:shadow-[0_0_0_2px_var(--accent)]">
              {departments.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDepartments((ds) => ds.filter((x) => x !== d))}
                  aria-label={`Remove ${d}`}
                  className="inline-flex items-center gap-1 rounded-full bg-control px-2.5 py-1 text-[13px] hover:bg-control-hover"
                >
                  {d} <span aria-hidden className="text-ink-3">×</span>
                </button>
              ))}
              <input
                aria-label="Add a department"
                value={deptDraft}
                maxLength={80}
                onChange={(e) => setDeptDraft(e.target.value)}
                onKeyDown={onDeptKey}
                onBlur={addDept}
                placeholder={departments.length ? 'Add another' : 'Type a department, press Enter'}
                className="min-w-[160px] flex-1 bg-transparent px-1 text-[15px] outline-none placeholder:text-ink-3"
              />
            </div>
            <p className="mt-1 text-[12px] text-ink-3">The admin starts in the first department. They can add more later.</p>
          </div>
          <label className="block">
            <span className="mb-1 block text-[12px] text-ink-2">First admin’s name</span>
            <input required maxLength={40} value={adminName} onChange={(e) => setAdminName(e.target.value)} className={field} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] text-ink-2">First admin’s email</span>
            <input required type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} placeholder="admin@company.com" className={field} />
          </label>
        </div>
        {error && <p className="mt-3 text-[13px] text-[var(--p-high)]">{error}</p>}
        <div className="mt-4 flex justify-end gap-2.5">
          <button type="button" onClick={onCancel} className="h-10 rounded-xl bg-control px-4 text-[14px] hover:bg-control-hover">
            Cancel
          </button>
          <button
            type="submit"
            disabled={!valid || busy}
            className="h-10 rounded-xl bg-fab px-4 text-[14px] text-fab-ink transition-[opacity,transform] active:scale-[0.97] disabled:opacity-40"
          >
            {busy ? 'Creating…' : 'Create company'}
          </button>
        </div>
      </div>
    </motion.form>
  )
}

/** One-time sign-in details to hand to a company admin. */
function Credentials({ title, email, password, onDone }: { title: string; email: string; password: string; onDone: () => void }) {
  const copy = async () => {
    const text = `Taskie: ${location.origin}\nEmail: ${email}\nTemporary password: ${password}\n(Change it in Settings after signing in.)`
    toast((await copyText(text)) ? 'Sign-in details copied' : 'Couldn’t copy')
  }
  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      className="overflow-hidden"
    >
      <div className="mt-4 rounded-2xl bg-[color-mix(in_srgb,var(--p-low)_12%,transparent)] p-4 text-[14px]">
        <p className="font-medium">{title}</p>
        <p className="mt-2 text-ink-2">
          Email: <span className="text-ink">{email}</span>
        </p>
        <p className="text-ink-2">
          Temporary password: <code className="rounded bg-field px-1.5 py-0.5 text-ink select-all">{password}</code>
        </p>
        <p className="mt-2 text-[12px] text-ink-2">Share it privately. It won’t be shown again.</p>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={copy} className="rounded-full bg-fab px-3 py-1.5 text-[13px] text-fab-ink active:scale-95">
            Copy sign-in details
          </button>
          <button type="button" onClick={onDone} className="rounded-full px-3 py-1.5 text-[13px] text-ink-2 hover:bg-control-hover">
            Done
          </button>
        </div>
      </div>
    </motion.div>
  )
}

// ---------- Recovery codes: get back in without email ----------

interface RecoveryStatus {
  left: number
  total: number
  createdAt: string | null
}

async function recovery<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke('owner-recovery', { body })
  if (error) throw new Error(await functionError(error, fallback))
  return data as T
}

/** One-time codes that reset the owner's password from the sign-in screen, no email needed. */
function RecoveryCodes() {
  const [status, setStatus] = useState<RecoveryStatus | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    recovery<RecoveryStatus>({ action: 'status' }, 'Couldn’t check your recovery codes.')
      .then(setStatus)
      .catch((err) => setError(err instanceof Error ? err.message : 'Couldn’t check your recovery codes.'))
  }, [])

  const generate = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await recovery<{ codes: string[] }>({ action: 'generate' }, 'Couldn’t create recovery codes.')
      setCodes(res.codes)
      setStatus({ left: res.codes.length, total: res.codes.length, createdAt: new Date().toISOString() })
      setConfirming(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t create recovery codes.')
    } finally {
      setBusy(false)
    }
  }

  const text = () =>
    `Taskie owner recovery codes\n${location.origin}\nMade ${new Date().toLocaleDateString('en-GB')}\n\nEach code works once. On the sign-in screen: Forgot password? → Use a recovery code.\n\n${codes!.join('\n')}\n`

  const download = () => {
    const url = URL.createObjectURL(new Blob([text()], { type: 'text/plain' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: 'taskie-recovery-codes.txt' })
    a.click()
    URL.revokeObjectURL(url)
  }

  const none = status && status.total === 0
  const low = status && status.total > 0 && status.left <= 2

  return (
    <section aria-label="Recovery codes" className="mt-6 rounded-2xl bg-[var(--card)] p-5 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-semibold">Recovery codes</h2>
          <p className="mt-1 max-w-[560px] text-[14px] text-ink-2">
            If you forget your password, use one of these on the sign-in screen (Forgot password? → Use a recovery code). Each works once. Keep them somewhere safe, like a password manager.
          </p>
          <p
            className={clsx(
              'mt-2 text-[13px] font-medium',
              none || low ? 'text-[var(--p-high)]' : 'text-[var(--p-low)]',
            )}
          >
            {!status
              ? error
                ? ''
                : 'Checking…'
              : none
                ? 'Not set up yet. Without codes, a forgotten owner password needs the Supabase dashboard.'
                : `${status.left} of ${status.total} codes left${status.createdAt ? ` · made ${new Date(status.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}${low ? '. Make new ones soon.' : ''}`}
          </p>
        </div>
        {!codes &&
          (confirming ? (
            <span className="flex items-center gap-3 text-[13px]">
              <span className="text-ink-2">Your old codes stop working.</span>
              <button type="button" disabled={busy} onClick={generate} className="font-medium text-[var(--p-high)] hover:underline">
                {busy ? 'Making…' : 'Make new codes'}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="text-ink-2 hover:underline">
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              disabled={busy || !status}
              onClick={() => (status && status.total > 0 ? setConfirming(true) : generate())}
              className="h-10 shrink-0 rounded-xl bg-fab px-4 text-[14px] text-fab-ink transition-transform active:scale-[0.97] disabled:opacity-50"
            >
              {busy ? 'Making…' : status && status.total > 0 ? 'Make new codes' : 'Create codes'}
            </button>
          ))}
      </div>
      {error && <p className="mt-2 text-[13px] text-[var(--p-high)]">{error}</p>}

      <AnimatePresence initial={false}>
        {codes && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'spring', bounce: 0, duration: 0.4 }}
            className="overflow-hidden"
          >
            <div className="mt-4 rounded-xl bg-[color-mix(in_srgb,var(--p-medium)_12%,transparent)] p-4">
              <p className="text-[13px] font-medium">Save these now. They won’t be shown again.</p>
              <ol className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[15px] tracking-wider select-all sm:grid-cols-5">
                {codes.map((c) => (
                  <li key={c} className="tabular-nums">
                    {c}
                  </li>
                ))}
              </ol>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => toast((await copyText(text())) ? 'Recovery codes copied' : 'Couldn’t copy')}
                  className="rounded-full bg-fab px-3.5 py-1.5 text-[13px] text-fab-ink active:scale-95"
                >
                  Copy
                </button>
                <button type="button" onClick={download} className="rounded-full bg-control px-3.5 py-1.5 text-[13px] text-ink hover:bg-control-hover active:scale-95">
                  Download .txt
                </button>
                <button type="button" onClick={() => setCodes(null)} className="rounded-full px-3.5 py-1.5 text-[13px] text-ink-2 hover:bg-control-hover">
                  I’ve saved them
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
