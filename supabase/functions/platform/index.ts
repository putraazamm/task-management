// Taskie owner dashboard API. Only users in public.platform_owners may call it.
// It never returns task contents: only per-company counts, storage and admin contacts.
//   POST { action: "list" }
//   POST { action: "create_company", name, departments: string[], adminName, adminEmail }
//   POST { action: "set_status", companyId, status: "active" | "suspended" }
//   POST { action: "reset_admin", userId }
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

function tempPassword(length = 14) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('')
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Free-plan quotas, shown as context on the dashboard.
const LIMITS = { fileBytes: 1024 ** 3, databaseBytes: 500 * 1024 ** 2, liveConnections: 200 }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Not signed in' }, 401)
  const { data: caller, error: callerError } = await admin.auth.getUser(token)
  if (callerError || !caller.user) return json({ error: 'Not signed in' }, 401)
  const { data: owner } = await admin.from('platform_owners').select('user_id').eq('user_id', caller.user.id).maybeSingle()
  if (!owner) return json({ error: 'Only the Taskie owner can do this' }, 403)

  let body: {
    action?: string
    name?: string
    departments?: string[]
    adminName?: string
    adminEmail?: string
    companyId?: string
    status?: string
    userId?: string
  }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid request' }, 400)
  }

  if (body.action === 'list') {
    const { data: companies, error } = await admin.rpc('platform_company_usage')
    if (error) return json({ error: error.message }, 500)
    // Whole-project totals (file total includes files whose task was already deleted).
    const { data: totals } = await admin.rpc('platform_totals').single()
    const t = totals as { file_bytes: number; files: number; database_bytes: number } | null
    return json({
      companies,
      totals: { fileBytes: Number(t?.file_bytes ?? 0), files: Number(t?.files ?? 0), databaseBytes: Number(t?.database_bytes ?? 0) },
      limits: LIMITS,
    })
  }

  if (body.action === 'create_company') {
    const name = body.name?.trim() ?? ''
    const departments = [...new Set((body.departments ?? []).map((d) => d.trim()).filter(Boolean))]
    const adminName = body.adminName?.trim() ?? ''
    const adminEmail = body.adminEmail?.trim().toLowerCase() ?? ''
    if (name.length < 1 || name.length > 80) return json({ error: 'Company name must be 1–80 characters' }, 400)
    if (!departments.length) return json({ error: 'Add at least one department' }, 400)
    if (departments.some((d) => d.length > 80)) return json({ error: 'Department names must be 80 characters or less' }, 400)
    if (adminName.length < 1 || adminName.length > 40) return json({ error: 'Admin name must be 1–40 characters' }, 400)
    if (!EMAIL_RE.test(adminEmail)) return json({ error: 'Enter a valid admin email' }, 400)

    const { data: company, error: cErr } = await admin.from('companies').insert({ name }).select('id').single()
    if (cErr || !company) return json({ error: 'Couldn’t create the company' }, 500)
    const undo = () => admin.from('companies').delete().eq('id', company.id)

    const { data: depts, error: dErr } = await admin
      .from('departments')
      .insert(departments.map((d) => ({ company_id: company.id, name: d })))
      .select('id, name')
    if (dErr || !depts?.length) {
      await undo()
      return json({ error: 'Couldn’t create the departments' }, 500)
    }

    const password = tempPassword()
    const { data: user, error: uErr } = await admin.auth.admin.createUser({
      email: adminEmail,
      password,
      email_confirm: true,
      user_metadata: { name: adminName },
      app_metadata: { invited: true },
    })
    if (uErr || !user.user) {
      await undo()
      const exists = uErr && /already|registered|exists/i.test(uErr.message)
      return json({ error: exists ? 'Someone with that email already has a Taskie account' : (uErr?.message ?? 'Couldn’t create the admin') }, exists ? 409 : 400)
    }
    const { error: pErr } = await admin
      .from('profiles')
      .update({ company_id: company.id, department_id: depts[0].id, role: 'admin' })
      .eq('id', user.user.id)
    if (pErr) {
      await admin.auth.admin.deleteUser(user.user.id)
      await undo()
      return json({ error: 'Couldn’t set up the admin. Nothing was created.' }, 500)
    }
    return json({ companyId: company.id, adminEmail, adminName, tempPassword: password })
  }

  if (body.action === 'set_status') {
    if (body.status !== 'active' && body.status !== 'suspended') return json({ error: 'Invalid status' }, 400)
    const { data: mine } = await admin.from('profiles').select('company_id').eq('id', caller.user.id).maybeSingle()
    if (body.status === 'suspended' && mine?.company_id === body.companyId) {
      return json({ error: 'You can’t suspend your own company' }, 400)
    }
    const { error } = await admin.from('companies').update({ status: body.status }).eq('id', body.companyId ?? '')
    if (error) return json({ error: error.message }, 400)
    return json({ ok: true })
  }

  if (body.action === 'reset_admin') {
    const { data: target } = await admin.from('profiles').select('role').eq('id', body.userId ?? '').maybeSingle()
    if (target?.role !== 'admin') return json({ error: 'Admin not found' }, 404)
    if (body.userId === caller.user.id) return json({ error: 'Change your own password in Settings' }, 400)
    const password = tempPassword()
    const { error } = await admin.auth.admin.updateUserById(body.userId!, { password })
    if (error) return json({ error: error.message }, 400)
    return json({ tempPassword: password })
  }

  return json({ error: 'Unknown action' }, 400)
})
