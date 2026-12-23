import { useSyncExternalStore } from 'react'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { supabase } from './supabase'

/**
 * Several Taskie accounts on one device (e.g. Personal and Work), Google-style.
 *
 * Every account signed in here is remembered with its latest tokens, so switching is one tap and
 * needs no password. Only the active account is "live" in the Supabase client; the others just wait
 * with their refresh token. Tokens live in localStorage, the same place Supabase keeps the active one.
 */
export interface SavedAccount {
  id: string
  email: string
  name: string
  avatar?: string
  /** "Personal", "Work" or anything the person typed */
  label?: string
  accessToken: string
  refreshToken: string
  /** Its sign-in ran out (e.g. password was reset): needs the password again */
  expired?: boolean
  lastUsed: number
}

export const LABEL_PRESETS = ['Personal', 'Work'] as const
export const MAX_LABEL = 20

const KEY = 'taskie.accounts'
const listeners = new Set<() => void>()

function read(): SavedAccount[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

let accounts: SavedAccount[] = read()

function write(next: SavedAccount[]) {
  accounts = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* storage full or blocked: switching just won't remember this time */
  }
  listeners.forEach((l) => l())
}

// Another tab signed in or switched → keep this tab's list fresh.
addEventListener('storage', (e) => {
  if (e.key !== KEY) return
  accounts = read()
  listeners.forEach((l) => l())
})

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Every account saved on this device, most recently used first. */
export function useSavedAccounts() {
  return useSyncExternalStore(subscribe, () => accounts)
}

const update = (id: string, patch: Partial<SavedAccount>) =>
  write(accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)))

/** Keep the saved list in step with the live session (sign-in, token refresh, switch). */
export function rememberSession(session: Session) {
  const u = session.user
  const meta = u.user_metadata ?? {}
  const prev = accounts.find((a) => a.id === u.id)
  const label = prev?.label ?? (typeof meta.account_label === 'string' && meta.account_label ? meta.account_label : undefined)
  const next: SavedAccount = {
    id: u.id,
    email: u.email ?? prev?.email ?? '',
    name: prev?.name ?? (typeof meta.full_name === 'string' ? meta.full_name : u.email?.split('@')[0] ?? 'Account'),
    avatar: prev?.avatar,
    label,
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    lastUsed: Date.now(),
  }
  write([next, ...accounts.filter((a) => a.id !== u.id)])
}

/** Name and photo come from the profile once it has loaded. */
export function rememberProfile(id: string, name: string, avatar?: string) {
  const a = accounts.find((x) => x.id === id)
  if (a && (a.name !== name || a.avatar !== avatar)) update(id, { name, avatar })
}

/** Label an account. The active one also stores it on the account, so it follows to other devices. */
export function setLabel(id: string, label: string | undefined, activeId: string | undefined) {
  const clean = label?.trim().slice(0, MAX_LABEL) || undefined
  update(id, { label: clean })
  if (id === activeId) void supabase.auth.updateUser({ data: { account_label: clean ?? null } })
}

/** Switch the app to another saved account. Returns false if it needs the password again. */
export async function switchTo(id: string): Promise<boolean> {
  const a = accounts.find((x) => x.id === id)
  if (!a) return false
  const { error } = await supabase.auth.setSession({ access_token: a.accessToken, refresh_token: a.refreshToken })
  if (error) {
    update(id, { expired: true })
    return false
  }
  update(id, { expired: false })
  return true
}

/** End an account's session on the server, using its own token (no admin rights involved). */
const revoke = (a: SavedAccount) => supabase.auth.admin.signOut(a.accessToken, 'local').catch(() => {})

/** Take an account off this device. */
export async function removeAccount(id: string) {
  const a = accounts.find((x) => x.id === id)
  write(accounts.filter((x) => x.id !== id))
  if (a) await revoke(a)
}

/**
 * Sign out of the account in use on this device only. If other accounts are saved, carry on in the
 * most recent one that still works; otherwise back to the sign-in screen.
 */
export async function signOutCurrent() {
  const { data } = await supabase.auth.getSession()
  const current = data.session
  const others = accounts.filter((a) => a.id !== current?.user.id && !a.expired)
  if (current) write(accounts.filter((a) => a.id !== current.user.id))
  for (const other of others) {
    if (await switchTo(other.id)) {
      if (current) void supabase.auth.admin.signOut(current.access_token, 'local').catch(() => {})
      return other
    }
  }
  await supabase.auth.signOut({ scope: 'local' })
  return null
}

// ---------- "Add account": the sign-in screen, while the current account stays signed in ----------

/** `email`: pre-filled when signing an expired account back in */
let adding: { since: string | null; email?: string } | null = null
const addingListeners = new Set<() => void>()
const setAdding = (v: typeof adding) => {
  adding = v
  addingListeners.forEach((l) => l())
}

export function useAddingAccount() {
  return useSyncExternalStore(
    (l) => {
      addingListeners.add(l)
      return () => addingListeners.delete(l)
    },
    () => adding,
  )
}

/** Show the sign-in screen to add (or re-sign-in) an account, without signing out. */
export async function startAddingAccount(email?: string) {
  const { data } = await supabase.auth.getSession()
  setAdding({ since: data.session?.access_token ?? null, email })
}

export const cancelAddingAccount = () => setAdding(null)

/** A new sign-in finished: leave "add account" mode. (A background token refresh doesn't count.) */
export function sessionChanged(event: AuthChangeEvent, session: Session | null) {
  if (adding && event === 'SIGNED_IN' && session && session.access_token !== adding.since) setAdding(null)
}

// ---------- Password reset link ----------
// Opening the emailed reset link signs the person in for a moment so they can pick a new password.
// Read the link before Supabase tidies the address bar (it does that right after starting).
let recovering = /type=recovery/.test(location.hash) || /type=recovery/.test(location.search)
const recoveringListeners = new Set<() => void>()

export function setRecoveringPassword(v: boolean) {
  if (recovering === v) return
  recovering = v
  recoveringListeners.forEach((l) => l())
}

export function useRecoveringPassword() {
  return useSyncExternalStore(
    (l) => {
      recoveringListeners.add(l)
      return () => recoveringListeners.delete(l)
    },
    () => recovering,
  )
}
