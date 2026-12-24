import { useState, type FormEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import clsx from 'clsx'
import { googleEnabled, supabase } from '../lib/supabase'
import { functionError } from '../lib/account'
import { switchTo, useSavedAccounts } from '../lib/accounts'
import { AccountRow } from './AccountSwitcher'
import { toast } from './Toaster'
import { markIntroForRedirect } from './WelcomeIntro'
import { RevealButton, useReveal } from './RevealButton'

const MIN_PASSWORD = 8

/** Error passed back in the URL (refused Google sign-in, expired reset link). */
function urlError() {
  const params = new URLSearchParams(location.hash.slice(1) || location.search)
  const desc = params.get('error_description')
  if (!desc) return null
  history.replaceState(null, '', location.pathname)
  if (/signup|not allowed/i.test(desc)) return 'That Google account isn’t on the team yet. Ask an admin to add your email.'
  if (/expired|invalid/i.test(desc)) return 'That reset link has expired or was already used. Ask for a new one below.'
  return desc
}

type Mode = 'signin' | 'forgot' | 'code'
const ORDER: Mode[] = ['signin', 'forgot', 'code']

const fieldGroup =
  'divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-field shadow-[0_0_0_1px_var(--line)] focus-within:shadow-[0_0_0_2px_var(--accent)]'
const field = 'block h-12 w-full bg-transparent px-4 text-[16px] outline-none placeholder:text-ink-3'
const primary =
  'h-12 w-full rounded-xl bg-fab text-[16px] font-medium text-fab-ink transition-[opacity,transform] active:scale-[0.98] disabled:opacity-50'
const linkBtn = 'text-accent hover:underline'

/** `onSigningIn(true)` arms the welcome intro; it only shows once a session exists. */
export function Login({
  onSigningIn,
  adding,
  currentId,
}: {
  onSigningIn: (on: boolean) => void
  /** Adding another account while still signed in to the current one */
  adding?: { email?: string; onCancel: () => void }
  currentId?: string
}) {
  const saved = useSavedAccounts()
  const current = saved.find((a) => a.id === currentId)
  // Accounts already on this device: one tap to use them, no password.
  const others = saved.filter((a) => a.id !== currentId)
  const [mode, setModeState] = useState<Mode>('signin')
  const [dir, setDir] = useState(1)
  const [email, setEmail] = useState(adding?.email ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(urlError)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const setMode = (m: Mode) => {
    setDir(ORDER.indexOf(m) >= ORDER.indexOf(mode) ? 1 : -1)
    setModeState(m)
    setError(null)
    setNotice(null)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    onSigningIn(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) {
      onSigningIn(false)
      setError(/invalid/i.test(error.message) ? 'Email or password is incorrect.' : error.message)
    }
  }

  const google = async () => {
    setError(null)
    markIntroForRedirect()
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + location.pathname },
    })
    if (error) setError(error.message)
  }

  const heading: Record<Mode, { title: string; sub: string }> = {
    signin: adding
      ? { title: 'Add an account', sub: 'Sign in with another account that’s already on a Taskie team.' }
      : { title: 'Taskie', sub: 'Sign in to your team’s board' },
    forgot: { title: 'Reset your password', sub: 'We’ll email you a link to choose a new one.' },
    code: { title: 'Use a recovery code', sub: 'For the Taskie owner: one of the codes you saved from the Owner dashboard.' },
  }

  return (
    <div className="grid min-h-dvh place-items-center px-5 py-10">
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="w-full max-w-[380px]"
      >
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/favicon.svg" alt="" className="mb-4 size-16 rounded-[18px] shadow-[var(--shadow-lift)]" />
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={mode}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
            >
              <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{heading[mode].title}</h1>
              <p className="mt-1 text-[15px] text-ink-2">{heading[mode].sub}</p>
            </motion.div>
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {notice && (
            <motion.p
              role="status"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="mb-3 overflow-hidden rounded-xl bg-[color-mix(in_srgb,var(--p-low)_14%,transparent)] px-4 py-3 text-[14px] text-ink"
            >
              {notice}
            </motion.p>
          )}
        </AnimatePresence>

        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.div
            key={mode}
            custom={dir}
            variants={{
              enter: (d: number) => ({ opacity: 0, x: d * 28 }),
              center: { opacity: 1, x: 0 },
              exit: (d: number) => ({ opacity: 0, x: d * -28 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ type: 'spring', bounce: 0, duration: 0.35 }}
          >
            {mode === 'signin' && (
              <>
                {others.length > 0 && (
                  <div className="mb-6">
                    <p className="mb-2 px-1 text-[12px] font-medium tracking-wide text-ink-2 uppercase">On this device</p>
                    <div className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-field shadow-[0_0_0_1px_var(--line)]">
                      {others.map((a) => (
                        <AccountRow
                          key={a.id}
                          account={a}
                          onClick={async () => {
                            if (!a.expired && (await switchTo(a.id))) {
                              adding?.onCancel()
                              toast(`Switched to ${a.name}${a.label ? ` (${a.label})` : ''}`)
                              return
                            }
                            setEmail(a.email)
                            setError('Your sign-in for this account ran out. Enter its password to continue.')
                          }}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <form onSubmit={submit} className="space-y-3">
                  <div className={fieldGroup}>
                    <input type="email" required autoComplete="email" placeholder="Email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
                    <PasswordField
                      required
                      autoComplete="current-password"
                      placeholder="Password"
                      aria-label="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <ErrorText error={error} />
                  <button type="submit" disabled={busy} className={primary}>
                    {busy ? 'Signing in…' : 'Sign in'}
                  </button>
                </form>

                {adding && (
                  <button
                    type="button"
                    onClick={adding.onCancel}
                    className="mt-3 h-12 w-full rounded-xl bg-control text-[16px] text-ink transition-[background-color,transform] hover:bg-control-hover active:scale-[0.98]"
                  >
                    {current ? `Back to ${current.name}` : 'Cancel'}
                  </button>
                )}

                {googleEnabled && (
                  <>
                    <div className="my-5 flex items-center gap-3 text-[13px] text-ink-3">
                      <span className="h-px flex-1 bg-[var(--line)]" />
                      or
                      <span className="h-px flex-1 bg-[var(--line)]" />
                    </div>
                    <button
                      type="button"
                      onClick={google}
                      className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-field text-[16px] shadow-[0_0_0_1px_var(--line)] transition-[background-color,transform] hover:bg-control-hover active:scale-[0.98]"
                    >
                      <GoogleIcon />
                      Continue with Google
                    </button>
                  </>
                )}

                <div className="mt-6 space-y-1.5 text-center text-[14px]">
                  <button type="button" onClick={() => setMode('forgot')} className={linkBtn}>
                    Forgot password?
                  </button>
                  <p className="text-ink-3">Need an account? Taskie is invite-only. Ask your team admin.</p>
                </div>
              </>
            )}

            {mode === 'forgot' && <ForgotPassword email={email} setEmail={setEmail} onBack={() => setMode('signin')} onUseCode={() => setMode('code')} />}

            {mode === 'code' && (
              <RecoveryCodeForm
                email={email}
                setEmail={setEmail}
                onBack={() => setMode('forgot')}
                onDone={() => {
                  setPassword('')
                  setMode('signin')
                  setNotice('Password changed. Sign in with your new password.')
                }}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  )
}

function ErrorText({ error }: { error: string | null }) {
  return (
    <AnimatePresence>
      {error && (
        <motion.p
          role="alert"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="px-1 text-[14px] text-[var(--p-high)]"
        >
          {error}
        </motion.p>
      )}
    </AnimatePresence>
  )
}

function Footer({ children }: { children: ReactNode }) {
  return <div className="mt-6 flex flex-col items-center gap-2 text-center text-[14px]">{children}</div>
}

/** Email a reset link. Says the same thing whether or not the email has an account. */
function ForgotPassword({
  email,
  setEmail,
  onBack,
  onUseCode,
}: {
  email: string
  setEmail: (v: string) => void
  onBack: () => void
  onUseCode: () => void
}) {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const address = email.trim()
    const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: location.origin + location.pathname })
    setBusy(false)
    if (error) {
      setError(/rate|seconds|many/i.test(error.message) ? 'Too many emails just now. Wait a minute and try again.' : error.message)
      return
    }
    setSentTo(address)
  }

  return (
    <>
      <AnimatePresence mode="wait" initial={false}>
        {sentTo ? (
          <motion.div
            key="sent"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: 'spring', bounce: 0.25, duration: 0.45 }}
            className="rounded-2xl bg-field p-5 text-center shadow-[0_0_0_1px_var(--line)]"
          >
            <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] text-accent">
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="5" width="18" height="14" rx="2.5" />
                <path d="m4 7 8 6 8-6" />
              </svg>
            </span>
            <p className="text-[17px] font-semibold">Check your email</p>
            <p className="mt-1 text-[14px] text-ink-2">
              If an account uses <span className="font-medium text-ink">{sentTo}</span>, a reset link is on its way. It can take a minute; check spam too.
            </p>
            <button type="button" onClick={() => setSentTo(null)} className={clsx(linkBtn, 'mt-3 text-[14px]')}>
              Use a different email
            </button>
          </motion.div>
        ) : (
          <motion.form key="form" onSubmit={send} className="space-y-3" exit={{ opacity: 0, transition: { duration: 0.12 } }}>
            <div className={fieldGroup}>
              <input type="email" required autoFocus autoComplete="email" placeholder="Email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
            </div>
            <ErrorText error={error} />
            <button type="submit" disabled={busy || !email.trim()} className={primary}>
              {busy ? 'Sending…' : 'Email me a reset link'}
            </button>
          </motion.form>
        )}
      </AnimatePresence>
      <Footer>
        <button type="button" onClick={onBack} className={linkBtn}>
          Back to sign in
        </button>
        <p className="text-ink-3">
          No access to that email?{' '}
          <span className="text-ink-2">Teammates: ask your admin to reset it from Settings → Team. Taskie owner:</span>{' '}
          <button type="button" onClick={onUseCode} className={linkBtn}>
            use a recovery code
          </button>
        </p>
      </Footer>
    </>
  )
}

/** The owner's way back in without email: a one-time recovery code. */
function RecoveryCodeForm({
  email,
  setEmail,
  onBack,
  onDone,
}: {
  email: string
  setEmail: (v: string) => void
  onBack: () => void
  onDone: () => void
}) {
  const [code, setCode] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const problem =
    next.length < MIN_PASSWORD ? `The new password needs at least ${MIN_PASSWORD} characters.` : next !== confirm ? 'The new passwords don’t match.' : null

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (problem) return setError(problem)
    setBusy(true)
    setError(null)
    const { error } = await supabase.functions.invoke('owner-recovery', {
      body: { action: 'redeem', email: email.trim(), code: code.trim(), password: next },
    })
    setBusy(false)
    if (error) return setError(await functionError(error, 'Couldn’t check the code. Try again.'))
    onDone()
  }

  return (
    <>
      <form onSubmit={submit} className="space-y-3">
        <div className={fieldGroup}>
          <input type="email" required autoComplete="email" placeholder="Owner email" aria-label="Owner email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
          <input
            required
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="Recovery code, e.g. ABCDE-FGHJK"
            aria-label="Recovery code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            className={clsx(field, 'font-mono tracking-wider')}
          />
        </div>
        <div className={fieldGroup}>
          <PasswordField required autoComplete="new-password" placeholder={`New password (${MIN_PASSWORD}+ characters)`} aria-label="New password" value={next} onChange={(e) => setNext(e.target.value)} />
          <PasswordField required autoComplete="new-password" placeholder="Repeat new password" aria-label="Repeat new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <ErrorText error={error} />
        <button type="submit" disabled={busy || !email.trim() || !code.trim() || !next || !confirm} className={primary}>
          {busy ? 'Checking…' : 'Set new password'}
        </button>
      </form>
      <Footer>
        <button type="button" onClick={onBack} className={linkBtn}>
          Back
        </button>
        <p className="text-ink-3">Each code works once. Make new ones any time in the Owner dashboard.</p>
      </Footer>
    </>
  )
}

/** After opening the emailed reset link: choose a new password, then carry on into Taskie. */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (next.length < MIN_PASSWORD) return setError(`The new password needs at least ${MIN_PASSWORD} characters.`)
    if (next !== confirm) return setError('The new passwords don’t match.')
    setBusy(true)
    setError(null)
    const { error } = await supabase.auth.updateUser({ password: next })
    setBusy(false)
    if (error) {
      setError(/different/i.test(error.message) ? 'Choose a password you haven’t used for this account.' : error.message)
      return
    }
    toast('Password updated')
    onDone()
  }

  return (
    <div className="grid min-h-dvh place-items-center px-5 py-10">
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="w-full max-w-[380px]"
      >
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/favicon.svg" alt="" className="mb-4 size-16 rounded-[18px] shadow-[var(--shadow-lift)]" />
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Set a new password</h1>
          <p className="mt-1 text-[15px] text-ink-2">Choose a password for your Taskie account.</p>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div className={fieldGroup}>
            <PasswordField required autoFocus autoComplete="new-password" placeholder={`New password (${MIN_PASSWORD}+ characters)`} aria-label="New password" value={next} onChange={(e) => setNext(e.target.value)} />
            <PasswordField required autoComplete="new-password" placeholder="Repeat new password" aria-label="Repeat new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          <ErrorText error={error} />
          <button type="submit" disabled={busy || !next || !confirm} className={primary}>
            {busy ? 'Saving…' : 'Save and continue'}
          </button>
        </form>
      </motion.div>
    </div>
  )
}

const GoogleIcon = () => (
  <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
)

export function Splash({ message }: { message?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.15 }}
        className="flex flex-col items-center gap-3 text-ink-2"
      >
        <motion.span
          className="size-7 rounded-full border-[2.5px] border-ink-3/30 border-t-ink-2"
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
        />
        {message && <p className="text-[14px]">{message}</p>}
      </motion.div>
    </div>
  )
}

/** A password field with an eye button to show what you've typed. */
function PasswordField(props: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'>) {
  const { type, shown, toggle } = useReveal()
  return (
    <div className="relative flex items-center">
      <input {...props} type={type} spellCheck={false} autoCapitalize="none" autoCorrect="off" className={clsx(field, 'pr-12')} />
      <RevealButton shown={shown} onToggle={toggle} className="absolute right-1.5" />
    </div>
  )
}
