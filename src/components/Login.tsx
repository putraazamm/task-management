import { useState, type FormEvent } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { googleEnabled, supabase } from '../lib/supabase'
import { switchTo, useSavedAccounts } from '../lib/accounts'
import { AccountRow } from './AccountSwitcher'
import { toast } from './Toaster'
import { markIntroForRedirect } from './WelcomeIntro'

/** Error passed back in the URL after a Google sign-in was refused. */
function oauthError() {
  const params = new URLSearchParams(location.hash.slice(1) || location.search)
  const desc = params.get('error_description')
  if (!desc) return null
  history.replaceState(null, '', location.pathname)
  return /signup|not allowed/i.test(desc)
    ? 'That Google account isn’t on the team yet. Ask an admin to add your email.'
    : desc
}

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
  const [email, setEmail] = useState(adding?.email ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(oauthError)
  const [busy, setBusy] = useState(false)
  const [showHelp, setShowHelp] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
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
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{adding ? 'Add an account' : 'Taskie'}</h1>
          <p className="mt-1 text-[15px] text-ink-2">
            {adding ? 'Sign in with another account that’s already on a Taskie team.' : 'Sign in to your team’s board'}
          </p>
        </div>

        {others.length > 0 && (
          <div className="mb-6">
            <p className="mb-2 px-1 text-[12px] font-medium tracking-wide text-ink-2 uppercase">On this device</p>
            <div className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-field shadow-[0_0_0_1px_var(--line)]">
              {others.map((a) => (
                <AccountRow
                  key={a.id}
                  account={a}
                  onClick={async () => {
                    if (a.expired) {
                      setEmail(a.email)
                      setError('Your sign-in for this account ran out. Enter its password to continue.')
                      return
                    }
                    if (await switchTo(a.id)) {
                      adding?.onCancel()
                      toast(`Switched to ${a.name}${a.label ? ` (${a.label})` : ''}`)
                    } else {
                      setEmail(a.email)
                      setError('Your sign-in for this account ran out. Enter its password to continue.')
                    }
                  }}
                />
              ))}
            </div>
          </div>
        )}

        <form onSubmit={submit} className="space-y-3">
          <div className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl bg-field shadow-[0_0_0_1px_var(--line)] focus-within:shadow-[0_0_0_2px_var(--accent)]">
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="Email"
              aria-label="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="block h-12 w-full bg-transparent px-4 text-[16px] outline-none placeholder:text-ink-3"
            />
            <input
              type="password"
              required
              autoComplete="current-password"
              placeholder="Password"
              aria-label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="block h-12 w-full bg-transparent px-4 text-[16px] outline-none placeholder:text-ink-3"
            />
          </div>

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

          <button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-xl bg-fab text-[16px] font-medium text-fab-ink transition-[opacity,transform] active:scale-[0.98] disabled:opacity-50"
          >
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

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
              <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
              </svg>
              Continue with Google
            </button>
          </>
        )}

        {adding && (
          <button
            type="button"
            onClick={adding.onCancel}
            className="mt-3 h-12 w-full rounded-xl bg-control text-[16px] text-ink transition-[background-color,transform] hover:bg-control-hover active:scale-[0.98]"
          >
            {current ? `Back to ${current.name}` : 'Cancel'}
          </button>
        )}

        <div className="mt-6 text-center text-[14px]">
          <button type="button" onClick={() => setShowHelp((s) => !s)} className="text-accent hover:underline">
            Forgot password or need an account?
          </button>
          <AnimatePresence>
            {showHelp && (
              <motion.p
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-2 overflow-hidden text-ink-2"
              >
                This board is invite-only. Ask your team admin to add you or to reset your password from Settings.
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  )
}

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
