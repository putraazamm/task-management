import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { FunctionsHttpError } from '@supabase/supabase-js'
import type { Member, Org, Role } from '../types'
import { supabase } from './supabase'

// ---------- session ----------

export function useSession() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  return { session, loading }
}

// ---------- account (profiles + org settings) ----------

const PROFILE_COLUMNS = 'id, name, email, role, avatar'

async function functionError(error: unknown, fallback: string) {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json()
      if (body?.error) return String(body.error)
    } catch {
      /* not JSON */
    }
  }
  return fallback
}

export function useAccountState(session: Session) {
  const [members, setMembers] = useState<Member[] | null>(null)
  const [org, setOrg] = useState<Org | null>(null)
  const [loadError, setLoadError] = useState(false)
  const userId = session.user.id

  const load = useCallback(async () => {
    const [p, o] = await Promise.all([
      supabase.from('profiles').select(PROFILE_COLUMNS).order('name'),
      supabase.from('org_settings').select('company, department').single(),
    ])
    // Removed from the team: the profile list no longer includes us (and org settings are hidden).
    if (!p.error && !p.data.some((m) => m.id === userId)) {
      setLoadError(false)
      setMembers(p.data as Member[])
      return
    }
    if (p.error || o.error) return setLoadError(true)
    setLoadError(false)
    setMembers(p.data.map((m) => ({ ...m, avatar: m.avatar ?? undefined, email: m.email ?? undefined })) as Member[])
    setOrg(o.data)
  }, [userId])

  useEffect(() => {
    load()
    // Names, photos, roles and the company label update live for everyone.
    const channel = supabase
      .channel('account')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'org_settings' }, load)
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [load])

  const me = members?.find((m) => m.id === userId)
  const isAdmin = me?.role === 'admin'
  /** Users who signed in only with Google have no password yet. */
  const hasPassword = session.user.identities?.some((i) => i.provider === 'email') ?? false

  return useMemo(() => {
    const byId = (id: string) => members?.find((m) => m.id === id)
    return {
      ready: !!me && !!org,
      loadError,
      /** Signed in, but no profile row (shouldn't happen; trigger creates it) */
      missingProfile: !!members && !me,
      me: me as Member,
      isAdmin,
      hasPassword,
      email: session.user.email ?? '',
      members: members ?? [],
      org: org as Org,
      member: byId,
      /** Name for a member id; `emptyLabel` when the id is blank (e.g. their account was removed). */
      /** Mirrors the database rules: admins edit anything; teammates edit tasks they created. */
      canEditTask: (t: { assignerId: string }) => isAdmin || (!!me && t.assignerId === me.id),
      /** Admins move anything; teammates move tasks assigned to them. */
      canMoveTask: (t: { assigneeId: string }) => isAdmin || (!!me && t.assigneeId === me.id),
      /** Admins delete anything; teammates delete tasks they created for themselves. */
      canDeleteTask: (t: { assignerId: string; assigneeId: string }) =>
        isAdmin || (!!me && t.assignerId === me.id && t.assigneeId === me.id),
      memberName: (id: string, emptyLabel = 'Unassigned') => (id ? (byId(id)?.name ?? 'Former teammate') : emptyLabel),

      updateMe: async (patch: Partial<Pick<Member, 'name' | 'avatar'>>) => {
        const changes: { name?: string; avatar?: string | null } = {}
        if (patch.name !== undefined) changes.name = patch.name
        if ('avatar' in patch) changes.avatar = patch.avatar ?? null
        const { error } = await supabase.from('profiles').update(changes).eq('id', userId)
        if (error) throw new Error('Couldn’t save your profile.')
        await load()
      },

      updateOrg: async (patch: Org) => {
        if (!isAdmin) throw new Error('Only an admin can change the company or department.')
        const { error } = await supabase
          .from('org_settings')
          .update({ ...patch, updated_at: new Date().toISOString() })
          .eq('id', true)
        if (error) throw new Error('Couldn’t save the company details.')
        await load()
      },

      setRole: async (memberId: string, role: Role) => {
        const { error } = await supabase.from('profiles').update({ role }).eq('id', memberId)
        if (error) throw new Error('Couldn’t change the role.')
        await load()
      },

      /** Admin: create a teammate account; returns a one-time temporary password. */
      createMember: async (name: string, email: string) => {
        const { data, error } = await supabase.functions.invoke('manage-members', {
          body: { action: 'create', name, email },
        })
        if (error) throw new Error(await functionError(error, 'Couldn’t add teammate.'))
        await load()
        return data as { tempPassword: string; email: string; name: string }
      },

      /** Admin: give a teammate a new temporary password. */
      resetMemberPassword: async (memberId: string) => {
        const { data, error } = await supabase.functions.invoke('manage-members', {
          body: { action: 'reset', userId: memberId },
        })
        if (error) throw new Error(await functionError(error, 'Couldn’t reset password.'))
        return data as { tempPassword: string }
      },

      /** Admin: delete a teammate's account. Their tasks stay on the board, unassigned. */
      removeMember: async (memberId: string) => {
        const { error } = await supabase.functions.invoke('manage-members', {
          body: { action: 'remove', userId: memberId },
        })
        if (error) throw new Error(await functionError(error, 'Couldn’t remove teammate.'))
        await load()
      },

      changePassword: async (current: string, next: string) => {
        if (hasPassword) {
          // Confirm the current password before changing it.
          const { error } = await supabase.auth.signInWithPassword({ email: session.user.email!, password: current })
          if (error) throw new Error('Current password is incorrect.')
        }
        const { error } = await supabase.auth.updateUser({ password: next })
        if (error) throw new Error(error.message || 'Couldn’t update password.')
      },

      signOut: () => supabase.auth.signOut(),
    }
  }, [members, org, me, isAdmin, hasPassword, loadError, session.user, userId, load])
}

export type Account = ReturnType<typeof useAccountState>

export const AccountContext = createContext<Account | null>(null)

export function useAccount() {
  const ctx = useContext(AccountContext)
  if (!ctx) throw new Error('AccountContext missing')
  return ctx
}
