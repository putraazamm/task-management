import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { Member, Org, Role } from '../types'
import { SIGNED_IN_ID, sampleMembers, sampleOrg } from './sampleData'

// Local stand-in for the accounts that Supabase Auth + a `profiles` table will
// provide in step 3. Admin-only rules here are UI rules; the real enforcement
// will be database security policies, so a teammate can't bypass them.
const STORAGE_KEY = 'tasks.account.v1'

interface Stored {
  members: Member[]
  org: Org
  meId: string
}

function load(): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const s = JSON.parse(raw) as Stored
      if (Array.isArray(s.members) && s.org && s.meId) return s
    }
  } catch {
    /* fall back to sample */
  }
  return { members: sampleMembers, org: sampleOrg, meId: SIGNED_IN_ID }
}

function save(s: Stored) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
  } catch {
    /* storage full or unavailable */
  }
}

export class NotConnectedError extends Error {}

export function useAccountState() {
  const [state, setState] = useState<Stored>(load)

  const update = useCallback((fn: (s: Stored) => Stored) => {
    setState((prev) => {
      const next = fn(prev)
      save(next)
      return next
    })
  }, [])

  const me = state.members.find((m) => m.id === state.meId) ?? state.members[0]
  const isAdmin = me.role === 'admin'

  return useMemo(
    () => ({
      me,
      isAdmin,
      members: state.members,
      org: state.org,
      memberName: (id: string) => state.members.find((m) => m.id === id)?.name ?? 'Unknown',
      member: (id: string) => state.members.find((m) => m.id === id),
      updateMe: (patch: Partial<Pick<Member, 'name' | 'avatar'>>) =>
        update((s) => ({ ...s, members: s.members.map((m) => (m.id === s.meId ? { ...m, ...patch } : m)) })),
      updateOrg: (patch: Partial<Org>) => {
        if (!isAdmin) throw new Error('Only an admin can change the company or department.')
        update((s) => ({ ...s, org: { ...s.org, ...patch } }))
      },
      /** Dev-only: preview the app as a teammate without admin rights. */
      setMyRole: (role: Role) =>
        update((s) => ({ ...s, members: s.members.map((m) => (m.id === s.meId ? { ...m, role } : m)) })),
      changePassword: async (current: string, next: string): Promise<void> => {
        void current
        void next
        throw new NotConnectedError(
          'Password changes will work once team login is connected (Supabase, step 3). Nothing was changed.',
        )
      },
    }),
    [me, isAdmin, state.members, state.org, update],
  )
}

export type Account = ReturnType<typeof useAccountState>

export const AccountContext = createContext<Account | null>(null)

export function useAccount() {
  const ctx = useContext(AccountContext)
  if (!ctx) throw new Error('AccountContext missing')
  return ctx
}
