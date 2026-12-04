// Company-admin account management (scoped to the admin's own company).
//   POST { action: "create", email, name, departmentId, role? } -> new teammate + temporary password
//   POST { action: "reset", userId }                          -> new temporary password
//   POST { action: "remove", userId }                         -> deletes the teammate's account (tasks are kept)
// Temporary passwords are returned once so the admin can pass them on (no email/SMTP needed).
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// No look-alike characters (0/O, 1/l/I) so it can be read out or typed easily.
function tempPassword(length = 14) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // Who is calling, and are they an admin of an active company?
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Not signed in' }, 401)
  const { data: caller, error: callerError } = await admin.auth.getUser(token)
  if (callerError || !caller.user) return json({ error: 'Not signed in' }, 401)

  const { data: me } = await admin
    .from('profiles')
    .select('role, company_id, companies(status)')
    .eq('id', caller.user.id)
    .single()
  const companyActive = (me?.companies as { status?: string } | null)?.status === 'active'
  if (me?.role !== 'admin' || !me.company_id || !companyActive) {
    return json({ error: 'Only an admin can manage teammates' }, 403)
  }
  const companyId = me.company_id as string

  let body: { action?: string; email?: string; name?: string; userId?: string; departmentId?: string; role?: string }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid request' }, 400)
  }

  /** The target must be someone in the caller's own company (never another company). */
  const sameCompany = async (userId?: string) => {
    if (!userId) return false
    const { data } = await admin.from('profiles').select('company_id').eq('id', userId).single()
    return data?.company_id === companyId
  }

  if (body.action === 'create') {
    const email = body.email?.trim().toLowerCase() ?? ''
    const name = body.name?.trim() ?? ''
    const role = body.role === 'admin' ? 'admin' : 'member'
    if (!EMAIL_RE.test(email)) return json({ error: 'Enter a valid email address' }, 400)
    if (name.length < 1 || name.length > 40) return json({ error: 'Name must be 1–40 characters' }, 400)
    const { data: dept } = await admin.from('departments').select('company_id').eq('id', body.departmentId ?? '').maybeSingle()
    if (dept?.company_id !== companyId) return json({ error: 'Choose a department' }, 400)

    const password = tempPassword()
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
      // Only the service role can set app_metadata; the database requires it for new accounts.
      app_metadata: { invited: true },
    })
    if (error) {
      const exists = /already|registered|exists/i.test(error.message)
      return json({ error: exists ? 'Someone with that email already has an account' : error.message }, exists ? 409 : 400)
    }
    const { error: profileError } = await admin
      .from('profiles')
      .update({ company_id: companyId, department_id: body.departmentId, role })
      .eq('id', data.user.id)
    if (profileError) {
      await admin.auth.admin.deleteUser(data.user.id)
      return json({ error: 'Couldn’t set up the account. Nothing was created.' }, 500)
    }
    return json({ id: data.user.id, email, name, tempPassword: password })
  }

  if (body.action === 'reset') {
    if (body.userId === caller.user.id) return json({ error: 'Change your own password in Settings' }, 400)
    if (!(await sameCompany(body.userId))) return json({ error: 'Teammate not found' }, 404)
    const password = tempPassword()
    const { error } = await admin.auth.admin.updateUserById(body.userId!, { password })
    if (error) return json({ error: error.message }, 400)
    return json({ tempPassword: password })
  }

  if (body.action === 'remove') {
    if (body.userId === caller.user.id) return json({ error: 'You can’t remove yourself' }, 400)
    if (!(await sameCompany(body.userId))) return json({ error: 'Teammate not found' }, 404)
    // Deleting the auth user cascades to their profile; their tasks stay,
    // with assignee/assigner set to null. Access ends at once (RLS requires a profile).
    const { error } = await admin.auth.admin.deleteUser(body.userId!)
    if (error) return json({ error: error.message }, 400)
    return json({ removed: true })
  }

  return json({ error: 'Unknown action' }, 400)
})
