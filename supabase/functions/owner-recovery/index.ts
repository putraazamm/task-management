// Recovery codes for the Taskie owner: reset the owner's password without email.
//   POST { action: "status" }                       (owner, signed in) -> { left, total, createdAt }
//   POST { action: "generate" }                     (owner, signed in) -> { codes: string[] }  (shown once)
//   POST { action: "redeem", email, code, password } (anyone)           -> { ok: true }
// Only SHA-256 hashes of the codes are stored; each code works once; 5 tries per email per hour.
// Deploy with verify_jwt = false: "redeem" is used while signed out.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const MIN_PASSWORD = 8
// No look-alike characters, so codes can be read off paper.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** "ABCDE-FGHJK" (50 bits) */
function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
  return `${chars.slice(0, 5)}-${chars.slice(5)}`
}

/** Codes are compared without dashes, spaces or case. */
async function hash(code: string) {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clean))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  let body: { action?: string; email?: string; code?: string; password?: string }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid request' }, 400)
  }

  if (body.action === 'redeem') {
    const email = body.email?.trim() ?? ''
    const code = body.code?.trim() ?? ''
    const password = body.password ?? ''
    if (!email || !code) return json({ error: 'Enter your email and a recovery code.' }, 400)
    if (password.length < MIN_PASSWORD) return json({ error: `The new password needs at least ${MIN_PASSWORD} characters.` }, 400)
    const { data: uid, error } = await admin.rpc('redeem_owner_recovery', { p_email: email, p_hash: await hash(code) })
    if (error) return json({ error: /Too many/.test(error.message) ? error.message : 'Couldn’t check the code. Try again.' }, 429)
    // Same answer for "no such owner" and "wrong code", so it can't be used to probe emails.
    if (!uid) return json({ error: 'That email and recovery code don’t match. Check the code and try again.' }, 400)
    const { error: pwError } = await admin.auth.admin.updateUserById(uid as string, { password })
    if (pwError) return json({ error: pwError.message }, 400)
    return json({ ok: true })
  }

  // Everything else: the signed-in owner only.
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Not signed in' }, 401)
  const { data: caller } = await admin.auth.getUser(token)
  if (!caller?.user) return json({ error: 'Not signed in' }, 401)
  const { data: owner } = await admin.from('platform_owners').select('user_id').eq('user_id', caller.user.id).maybeSingle()
  if (!owner) return json({ error: 'Only the Taskie owner can do this' }, 403)

  if (body.action === 'status') {
    const { data, error } = await admin.rpc('owner_recovery_status', { p_user: caller.user.id })
    if (error) return json({ error: error.message }, 500)
    const s = data as { left: number; total: number; created_at: string | null }
    return json({ left: s.left, total: s.total, createdAt: s.created_at })
  }

  if (body.action === 'generate') {
    const codes = Array.from({ length: 10 }, newCode)
    const hashes = await Promise.all(codes.map(hash))
    const { error } = await admin.rpc('set_owner_recovery_codes', { p_user: caller.user.id, p_hashes: hashes })
    if (error) return json({ error: error.message }, 500)
    return json({ codes })
  }

  return json({ error: 'Unknown action' }, 400)
})
