import type { Db } from './db.js'

export type SessionUser = {
  id: number
  email: string
  status: string
  emailConfirmed: boolean
  roles: string[]
  directions: number[]
  name: string
}

const SESSION_KEY = 'aktiv-tak-session'

export async function hashPassword(password: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(password))
  return `sha256$${Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')}`
}

export async function checkPassword(password: string, passwordHash: string) {
  return (await hashPassword(password)) === passwordHash
}

export function newToken() {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function tokenHash(token: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function createSession(db: Db, userId: number) {
  const token = newToken()
  await db.query(`insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '14 days')`, [
    await tokenHash(token),
    userId,
  ])
  localStorage.setItem(SESSION_KEY, token)
  return token
}

export async function dropSession(db: Db) {
  const token = localStorage.getItem(SESSION_KEY)
  localStorage.removeItem(SESSION_KEY)
  if (!token) return
  await db.query(`delete from sessions where token_hash = $1`, [await tokenHash(token)])
}

export async function currentUser(db: Db): Promise<SessionUser | null> {
  const token = localStorage.getItem(SESSION_KEY)
  if (!token) return null
  const row = await db.query<{
    id: number
    email: string
    status: string
    email_confirmed: boolean
    last_name: string | null
    first_name: string | null
  }>(
    `select u.id, u.email, u.status, u.email_confirmed, p.last_name, p.first_name
     from sessions s
     join users u on u.id = s.user_id
     left join student_profiles p on p.user_id = u.id
     where s.token_hash = $1 and s.expires_at > now()`,
    [await tokenHash(token)],
  )
  const user = row.rows[0]
  if (!user) return null
  const roles = await db.query<{ role: string }>(`select role from user_roles where user_id = $1`, [user.id])
  const directions = await db.query<{ direction_id: number }>(`select direction_id from moderator_directions where user_id = $1`, [user.id])
  const name = user.last_name ? `${user.last_name} ${user.first_name}` : user.email
  return {
    id: Number(user.id),
    email: user.email,
    status: user.status,
    emailConfirmed: user.email_confirmed,
    roles: roles.rows.map((r) => r.role),
    directions: directions.rows.map((d) => Number(d.direction_id)),
    name,
  }
}

export function isStaff(user: SessionUser) {
  return user.roles.includes('admin') || user.roles.includes('moderator')
}

export function isAdmin(user: SessionUser) {
  return user.roles.includes('admin')
}

export async function audit(db: Db, actorId: number, action: string, detail = '') {
  await db.query(`insert into audit_log (actor_id, action, detail) values ($1, $2, $3)`, [actorId, action, detail])
}

export async function notify(db: Db, userId: number, text: string) {
  await db.query(`insert into notifications (user_id, text) values ($1, $2)`, [userId, text])
}
