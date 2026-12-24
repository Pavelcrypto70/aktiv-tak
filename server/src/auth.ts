import { hash, verify } from '@node-rs/argon2'
import { createHash, randomBytes } from 'node:crypto'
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

const attempts = new Map<string, { n: number; until: number }>()

export function tooMany(key: string) {
  const now = Date.now()
  const row = attempts.get(key)
  if (row && row.until > now && row.n >= 8) return true
  return false
}

export function noteAttempt(key: string, ok: boolean) {
  const now = Date.now()
  if (ok) {
    attempts.delete(key)
    return
  }
  const row = attempts.get(key)
  if (!row || row.until < now) attempts.set(key, { n: 1, until: now + 15 * 60_000 })
  else row.n += 1
}

export async function hashPassword(password: string) {
  return hash(password)
}

export async function checkPassword(password: string, passwordHash: string) {
  return verify(passwordHash, password)
}

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export async function createSession(db: Db, userId: number) {
  const token = randomBytes(32).toString('hex')
  await db.query(`insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '14 days')`, [
    tokenHash(token),
    userId,
  ])
  return token
}

export async function dropSession(db: Db, token: string | undefined) {
  if (!token) return
  await db.query(`delete from sessions where token_hash = $1`, [tokenHash(token)])
}

export async function userBySession(db: Db, token: string | undefined): Promise<SessionUser | null> {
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
    [tokenHash(token)],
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

export function newToken() {
  return randomBytes(24).toString('hex')
}
