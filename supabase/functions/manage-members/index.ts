// Admin-only account management for the invite-only task board.
//   POST { action: "create", email, name }  -> creates a teammate with a temporary password
//   POST { action: "reset", userId }        -> issues a new temporary password
//   POST { action: "remove", userId }       -> deletes the teammate's account (tasks are kept)
// The temporary password is returned once so the admin can pass it on; the
// teammate changes it in Settings. (No email needed, so it works without SMTP.)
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

  // Who is calling, and are they an admin?
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Not signed in' }, 401)
  const { data: caller, error: callerError } = await admin.auth.getUser(token)
  if (callerError || !caller.user) return json({ error: 'Not signed in' }, 401)

  const { data: profile } = await admin.from('profiles').select('role').eq('id', caller.user.id).single()
  if (profile?.role !== 'admin') return json({ error: 'Only an admin can manage teammates' }, 403)

  let body: { action?: string; email?: string; name?: string; userId?: string }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid request' }, 400)
  }

  if (body.action === 'create') {
    const email = body.email?.trim().toLowerCase() ?? ''
    const name = body.name?.trim() ?? ''
    if (!EMAIL_RE.test(email)) return json({ error: 'Enter a valid email address' }, 400)
    if (name.length < 1 || name.length > 40) return json({ error: 'Name must be 1–40 characters' }, 400)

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
    return json({ id: data.user.id, email, name, tempPassword: password })
  }

  if (body.action === 'reset') {
    if (!body.userId) return json({ error: 'Missing teammate' }, 400)
    if (body.userId === caller.user.id) return json({ error: 'Change your own password in Settings' }, 400)
    const password = tempPassword()
    const { error } = await admin.auth.admin.updateUserById(body.userId, { password })
    if (error) return json({ error: error.message }, 400)
    return json({ tempPassword: password })
  }

  if (body.action === 'remove') {
    if (!body.userId) return json({ error: 'Missing teammate' }, 400)
    if (body.userId === caller.user.id) return json({ error: 'You can’t remove yourself' }, 400)
    // Deleting the auth user cascades to their profile; their tasks stay,
    // with assignee/assigner set to null. Access ends at once (RLS requires a profile).
    const { error } = await admin.auth.admin.deleteUser(body.userId)
    if (error) return json({ error: error.message }, 400)
    return json({ removed: true })
  }

  return json({ error: 'Unknown action' }, 400)
})
