import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { FunctionsHttpError } from '@supabase/supabase-js'
import type { Company, Department, Member, Role } from '../types'
import { supabase } from './supabase'
import { rememberSession, sessionChanged, setRecoveringPassword, signOutCurrent } from './accounts'

// ---------- session ----------

export function useSession() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) rememberSession(data.session)
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      // Remember every account signed in on this device (for switching), with its latest tokens.
      if (s) rememberSession(s)
      if (event === 'PASSWORD_RECOVERY') setRecoveringPassword(true)
      sessionChanged(event, s)
      setSession(s)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return { session, loading }
}

// ---------- account (company, departments, people) ----------

const PROFILE_COLUMNS = 'id, name, email, role, avatar, department_id'

export async function functionError(error: unknown, fallback: string) {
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

type ProfileRow = {
  id: string
  name: string
  email: string | null
  role: Role
  avatar: string | null
  department_id: string | null
}

export function useAccountState(session: Session) {
  const [members, setMembers] = useState<Member[] | null>(null)
  const [company, setCompany] = useState<Company | null>(null)
  const [departments, setDepartments] = useState<Department[]>([])
  const [isOwner, setIsOwner] = useState(false)
  /** Signed in, but the company is suspended (or the account isn't in one) */
  const [noCompany, setNoCompany] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const userId = session.user.id

  const load = useCallback(async () => {
    const [p, c, d, o] = await Promise.all([
      supabase.from('profiles').select(PROFILE_COLUMNS).order('name'),
      supabase.from('companies').select('id, name').maybeSingle(),
      supabase.from('departments').select('id, name').order('created_at'),
      supabase.from('platform_owners').select('user_id').eq('user_id', userId).maybeSingle(),
    ])
    if (p.error || c.error || d.error) return setLoadError(true)
    setLoadError(false)
    setIsOwner(!!o.data)
    setMembers(
      (p.data as ProfileRow[]).map((m) => ({
        id: m.id,
        name: m.name,
        role: m.role,
        email: m.email ?? undefined,
        avatar: m.avatar ?? undefined,
        departmentId: m.department_id ?? undefined,
      })),
    )
    // Removed from the team, or the company is suspended: no company is visible any more.
    setNoCompany(!c.data)
    setCompany(c.data)
    setDepartments(d.data)
  }, [userId])

  useEffect(() => {
    load()
    // Names, photos, roles, departments and the company name update live for everyone.
    const channel = supabase
      .channel('account')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'companies' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'departments' }, load)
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
    const mutate = async (op: PromiseLike<{ error: unknown }>, message: string) => {
      const { error } = await op
      if (error) throw new Error(message)
      await load()
    }
    return {
      ready: !!me && !!company,
      loadError,
      /** Removed from the team, or the company was suspended */
      noAccess: !!members && (!me || noCompany),
      me: me as Member,
      isAdmin,
      isOwner,
      hasPassword,
      email: session.user.email ?? '',
      members: members ?? [],
      company: company as Company,
      departments,
      member: byId,
      departmentName: (id?: string) => departments.find((d) => d.id === id)?.name ?? 'No department',
      /** Mirrors the database rules: admins edit anything; teammates edit tasks they created. */
      canEditTask: (t: { assignerId: string }) => isAdmin || (!!me && t.assignerId === me.id),
      /** Admins move anything; teammates move tasks assigned to them. */
      canMoveTask: (t: { assigneeId: string }) => isAdmin || (!!me && t.assigneeId === me.id),
      /** Admins delete anything; teammates delete tasks they created for themselves. */
      canDeleteTask: (t: { assignerId: string; assigneeId: string }) =>
        isAdmin || (!!me && t.assignerId === me.id && t.assigneeId === me.id),
      /** Name for a member id; `emptyLabel` when the id is blank (e.g. their account was removed). */
      memberName: (id: string, emptyLabel = 'Unassigned') => (id ? (byId(id)?.name ?? 'Former teammate') : emptyLabel),

      updateMe: async (patch: Partial<Pick<Member, 'name' | 'avatar'>>) => {
        const changes: { name?: string; avatar?: string | null } = {}
        if (patch.name !== undefined) changes.name = patch.name
        if ('avatar' in patch) changes.avatar = patch.avatar ?? null
        await mutate(supabase.from('profiles').update(changes).eq('id', userId), 'Couldn’t save your profile.')
      },

      // ----- company admin -----
      renameCompany: (name: string) =>
        mutate(supabase.from('companies').update({ name }).eq('id', company?.id ?? ''), 'Couldn’t rename the company.'),
      addDepartment: (name: string) =>
        mutate(
          supabase.from('departments').insert({ company_id: company?.id, name }),
          'Couldn’t add the department (is the name already used?).',
        ),
      renameDepartment: (id: string, name: string) =>
        mutate(supabase.from('departments').update({ name }).eq('id', id), 'Couldn’t rename the department.'),
      deleteDepartment: (id: string) =>
        mutate(
          supabase.from('departments').delete().eq('id', id),
          'Couldn’t delete the department. Move or delete its tasks first.',
        ),
      setMemberDepartment: (memberId: string, departmentId: string) =>
        mutate(supabase.from('profiles').update({ department_id: departmentId }).eq('id', memberId), 'Couldn’t change the department.'),
      setRole: (memberId: string, role: Role) =>
        mutate(supabase.from('profiles').update({ role }).eq('id', memberId), 'Couldn’t change the role.'),

      /** Admin: create a teammate account; returns a one-time temporary password. */
      createMember: async (name: string, email: string, departmentId: string) => {
        const { data, error } = await supabase.functions.invoke('manage-members', {
          body: { action: 'create', name, email, departmentId },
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

      signOut: () => signOutCurrent(),
    }
  }, [members, company, departments, me, isAdmin, isOwner, noCompany, hasPassword, loadError, session.user, userId, load])
}

export type Account = ReturnType<typeof useAccountState>

export const AccountContext = createContext<Account | null>(null)

export function useAccount() {
  const ctx = useContext(AccountContext)
  if (!ctx) throw new Error('AccountContext missing')
  return ctx
}
