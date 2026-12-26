import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import Fastify from 'fastify'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ExcelJS from 'exceljs'
import {
  audit,
  checkPassword,
  createSession,
  dropSession,
  hashPassword,
  isAdmin,
  isStaff,
  newToken,
  noteAttempt,
  notify,
  tooMany,
  userBySession,
  type SessionUser,
} from './auth.js'
import type { Db } from './db.js'
import { balances, cancelOrder, credit, purchase, reverse, scalePoints, yearRating } from './points.js'

const root = dirname(fileURLToPath(import.meta.url))

function fail(reply: { code: (n: number) => { send: (b: unknown) => unknown } }, status: number, message: string) {
  return reply.code(status).send({ error: message })
}

async function activeSemester(db: Db) {
  const row = await db.query<{ id: number; title: string; starts_on: string; ends_on: string; year_label: string; status: string; late_days: number }>(
    `select * from semesters where status in ('active', 'closing') order by starts_on desc limit 1`,
  )
  return row.rows[0]
}

function publicName(last: string, first: string) {
  return `${first} ${last.slice(0, 1)}.`
}

function dayOf(value: string | Date) {
  if (value instanceof Date) {
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${value.getFullYear()}-${month}-${day}`
  }
  const text = String(value)
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10)
  const parsed = new Date(text)
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10)
  return text.slice(0, 10)
}

async function ratingRows(db: Db, semesterId: number | null, yearLabel: string | null, directionId: number | null, groupId: number | null) {
  const rows = await db.query<{
    id: number
    last_name: string
    first_name: string
    middle_name: string
    group_code: string
    points: number
    activities: number
    directions: string | null
  }>(
    `select u.id, p.last_name, p.first_name, p.middle_name, g.code as group_code,
            coalesce(sum(l.rating_delta), 0)::int as points,
            count(*) filter (where l.kind in ('earn', 'special') and l.reverses_id is null)::int as activities,
            (select string_agg(d.short, ', ' order by d.short)
               from direction_members m join directions d on d.id = m.direction_id
              where m.user_id = u.id and m.status = 'confirmed') as directions
     from users u
     join student_profiles p on p.user_id = u.id
     left join groups g on g.id = p.group_id
     left join ledger_entries l on l.student_id = u.id
       and ($1::bigint is null or l.semester_id = $1)
       and ($2::text is null or l.semester_id in (select id from semesters where year_label = $2))
       and ($3::bigint is null or l.direction_id = $3)
     where u.status in ('active', 'archived')
       and ($4::bigint is null or p.group_id = $4)
     group by u.id, p.last_name, p.first_name, p.middle_name, g.code
     having coalesce(sum(l.rating_delta), 0) > 0
     order by points desc, p.last_name, p.first_name`,
    [semesterId, yearLabel, directionId, groupId],
  )
  let place = 0
  let prev = -1
  return rows.rows.map((row, index) => {
    const points = Number(row.points)
    if (points !== prev) place = index + 1
    prev = points
    return { ...row, id: Number(row.id), points, activities: Number(row.activities), place }
  })
}

export async function buildApp(db: Db) {
  const app = Fastify({ logger: false })
  await app.register(cookie)
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 5 } })

  app.addHook('preHandler', async (req) => {
    req.user = await userBySession(db, req.cookies.session)
  })

  const need = (req: { user: SessionUser | null }) => {
    if (!req.user) throw Object.assign(new Error('Нужно войти'), { statusCode: 401 })
    return req.user
  }
  const staff = (req: { user: SessionUser | null }) => {
    const user = need(req)
    if (!isStaff(user)) throw Object.assign(new Error('Недостаточно прав'), { statusCode: 403 })
    return user
  }
  const admin = (req: { user: SessionUser | null }) => {
    const user = need(req)
    if (!isAdmin(user)) throw Object.assign(new Error('Только администратор'), { statusCode: 403 })
    return user
  }
  const ownsDirection = (user: SessionUser, directionId: number) => isAdmin(user) || user.directions.includes(directionId)

  app.setErrorHandler((err, _req, reply) => {
    const status = (err as { statusCode?: number }).statusCode ?? 400
    reply.code(status >= 400 ? status : 400).send({ error: err.message })
  })

  app.post('/api/auth/register', async (req, reply) => {
    const body = req.body as Record<string, string | string[] | boolean>
    const email = String(body.email ?? '').trim().toLowerCase()
    const password = String(body.password ?? '')
    if (tooMany(`reg:${req.ip}`)) return fail(reply, 429, 'Слишком много попыток')
    if (!email.includes('@') || password.length < 8) return fail(reply, 400, 'Укажите почту и пароль не короче 8 символов')
    if (!body.consent) return fail(reply, 400, 'Нужно согласие на обработку данных')
    const birth = String(body.birthDate ?? '')
    const age = (Date.now() - new Date(birth).getTime()) / (365.25 * 24 * 3600 * 1000)
    if (age < 18 && !body.parentConsent) return fail(reply, 400, 'Для несовершеннолетнего нужно согласие родителя')
    const exists = await db.query(`select id from users where email = $1`, [email])
    if (exists.rows[0]) return fail(reply, 400, 'Эта почта уже зарегистрирована')
    const inserted = await db.query<{ id: number }>(
      `insert into users (email, password_hash, status, email_confirmed) values ($1, $2, 'pending', false) returning id`,
      [email, await hashPassword(password)],
    )
    const id = Number(inserted.rows[0].id)
    await db.query(`insert into user_roles (user_id, role) values ($1, 'student')`, [id])
    await db.query(
      `insert into student_profiles (user_id, last_name, first_name, middle_name, birth_date, phone, group_id, consent, parent_consent)
       values ($1, $2, $3, $4, $5, $6, $7, true, $8)`,
      [id, body.lastName, body.firstName, body.middleName ?? '', birth, body.phone ?? '', Number(body.groupId), Boolean(body.parentConsent)],
    )
    const dirs = Array.isArray(body.directionIds) ? body.directionIds : []
    for (const directionId of dirs) {
      await db.query(`insert into direction_members (user_id, direction_id, status) values ($1, $2, 'pending')`, [id, Number(directionId)])
    }
    const token = newToken()
    await db.query(`insert into mail_tokens (token, user_id, kind, expires_at) values ($1, $2, 'confirm', now() + interval '2 days')`, [token, id])
    return { ok: true, confirmToken: token }
  })

  app.post('/api/auth/confirm', async (req, reply) => {
    const token = String((req.body as { token?: string }).token ?? '')
    const row = await db.query<{ user_id: number }>(
      `select user_id from mail_tokens where token = $1 and kind = 'confirm' and expires_at > now()`,
      [token],
    )
    if (!row.rows[0]) return fail(reply, 400, 'Ссылка недействительна')
    await db.query(`update users set email_confirmed = true where id = $1`, [row.rows[0].user_id])
    await db.query(`delete from mail_tokens where token = $1`, [token])
    await notify(db, Number(row.rows[0].user_id), 'Почта подтверждена. Заявка ждёт проверки колледжем.')
    return { ok: true }
  })

  app.post('/api/auth/login', async (req, reply) => {
    const { email, password } = req.body as { email?: string; password?: string }
    const key = `login:${req.ip}`
    if (tooMany(key)) return fail(reply, 429, 'Слишком много попыток')
    const row = await db.query<{ id: number; password_hash: string; status: string }>(`select id, password_hash, status from users where email = $1`, [
      String(email ?? '').trim().toLowerCase(),
    ])
    const user = row.rows[0]
    const ok = user ? await checkPassword(String(password ?? ''), user.password_hash) : false
    noteAttempt(key, ok)
    if (!user || !ok) return fail(reply, 401, 'Неверная почта или пароль')
    if (user.status === 'blocked') return fail(reply, 403, 'Аккаунт заблокирован')
    const token = await createSession(db, Number(user.id))
    reply.setCookie('session', token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 14 * 24 * 3600 })
    return { ok: true }
  })

  app.post('/api/auth/logout', async (req, reply) => {
    await dropSession(db, req.cookies.session)
    reply.clearCookie('session', { path: '/' })
    return { ok: true }
  })

  app.post('/api/auth/forgot', async (req) => {
    const email = String((req.body as { email?: string }).email ?? '').trim().toLowerCase()
    const row = await db.query<{ id: number }>(`select id from users where email = $1`, [email])
    if (!row.rows[0]) return { ok: true }
    const token = newToken()
    await db.query(`insert into mail_tokens (token, user_id, kind, expires_at) values ($1, $2, 'reset', now() + interval '2 hours')`, [
      token,
      row.rows[0].id,
    ])
    return { ok: true, resetToken: token }
  })

  app.post('/api/auth/reset', async (req, reply) => {
    const { token, password } = req.body as { token?: string; password?: string }
    if (!password || password.length < 8) return fail(reply, 400, 'Пароль не короче 8 символов')
    const row = await db.query<{ user_id: number }>(
      `select user_id from mail_tokens where token = $1 and kind = 'reset' and expires_at > now()`,
      [token],
    )
    if (!row.rows[0]) return fail(reply, 400, 'Ссылка недействительна')
    await db.query(`update users set password_hash = $1 where id = $2`, [await hashPassword(password), row.rows[0].user_id])
    await db.query(`delete from mail_tokens where token = $1`, [token])
    return { ok: true }
  })

  app.get('/api/meta', async () => {
    const [groups, directions, levels, roles, types, semester] = await Promise.all([
      db.query(`select id, code, specialty, course from groups where archived = false order by code`),
      db.query(`select id, name, short, mark, color, college_wide from directions order by id`),
      db.query(`select id, name from levels order by sort`),
      db.query(`select id, name from roles order by sort`),
      db.query(`select id, name from activity_types order by name`),
      activeSemester(db),
    ])
    return { groups: groups.rows, directions: directions.rows, levels: levels.rows, roles: roles.rows, types: types.rows, semester }
  })

  app.get('/api/scale', async () => {
    const rules = await db.query(
      `select l.name as level, r.name as role, p.points, l.sort as ls, r.sort as rs
       from point_rules p join levels l on l.id = p.level_id join roles r on r.id = p.role_id
       order by l.sort, r.sort`,
    )
    const special = await db.query(
      `select s.name, s.points, d.short from special_rules s join directions d on d.id = s.direction_id order by s.id`,
    )
    return { rules: rules.rows, special: special.rows }
  })

  app.get('/api/me', async (req, reply) => {
    if (!req.user) return fail(reply, 401, 'Нужно войти')
    const user = req.user
    const profile = await db.query(
      `select p.*, g.code as group_code, g.specialty, g.course from student_profiles p left join groups g on g.id = p.group_id where p.user_id = $1`,
      [user.id],
    )
    const memberships = await db.query(
      `select m.direction_id, m.status, d.short, d.color, d.mark from direction_members m join directions d on d.id = m.direction_id where m.user_id = $1`,
      [user.id],
    )
    const semester = await activeSemester(db)
    const money = semester && user.roles.includes('student') ? await balances(db, user.id, Number(semester.id)) : { rating: 0, wallet: 0 }
    const acts = await db.query<{ n: number }>(
      `select count(*)::int as n from ledger_entries where student_id = $1 and kind in ('earn', 'special') and reverses_id is null`,
      [user.id],
    )
    const year = semester ? await yearRating(db, user.id, semester.year_label) : 0
    let place = null
    let total = 0
    let gap = 0
    if (semester && user.status === 'active') {
      const rows = await ratingRows(db, Number(semester.id), null, null, null)
      total = rows.length
      const mine = rows.find((r) => r.id === user.id)
      place = mine?.place ?? null
      const ahead = rows.filter((r) => mine && r.points > mine.points).at(-1)
      gap = ahead && mine ? ahead.points - mine.points : 0
    }
    const unread = await db.query<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and read = false`, [user.id])
    return { user, profile: profile.rows[0] ?? null, memberships: memberships.rows, semester, ...money, year, place, total, gap, activities: Number(acts.rows[0].n), unread: Number(unread.rows[0].n) }
  })

  app.get('/api/home', async (req) => {
    const user = need(req)
    if (user.status !== 'active') return { locked: true }
    const events = await db.query(
      `select e.id, e.title, e.starts_at, e.place, d.short, d.color
       from event_participants p join events e on e.id = p.event_id join directions d on d.id = e.direction_id
       where p.user_id = $1 and e.starts_at >= now() - interval '1 day'
       order by e.starts_at limit 3`,
      [user.id],
    )
    const ledger = await db.query(
      `select l.id, l.title, l.rating_delta, l.wallet_delta, l.kind, l.created_at, d.short
       from ledger_entries l left join directions d on d.id = l.direction_id
       where l.student_id = $1 and l.kind not in ('purchase', 'refund')
       order by l.created_at desc, l.id desc limit 5`,
      [user.id],
    )
    const claims = await db.query<{ n: number }>(`select count(*)::int as n from claims where user_id = $1 and status = 'review'`, [user.id])
    const tasks = await db.query<{ n: number }>(
      `select count(*)::int as n from task_assignees where user_id = $1 and status = 'returned'`,
      [user.id],
    )
    return { events: events.rows, ledger: ledger.rows, claims: Number(claims.rows[0].n), tasks: Number(tasks.rows[0].n) }
  })

  app.get('/api/events', async (req) => {
    const user = need(req)
    if (user.status !== 'active' && !isStaff(user)) throw Object.assign(new Error('Сначала дождитесь проверки'), { statusCode: 403 })
    const rows = await db.query(
      `select e.*, d.short, d.color, d.mark, l.name as level, t.name as type,
              (select count(*) from event_participants p where p.event_id = e.id and p.signup = 'registered')::int as taken,
              exists(select 1 from event_participants p where p.event_id = e.id and p.user_id = $1 and p.signup = 'registered') as registered,
              (select min(points) from point_rules where level_id = e.level_id)::int as points_min,
              (select max(points) from point_rules where level_id = e.level_id)::int as points_max
       from events e
       join directions d on d.id = e.direction_id
       join levels l on l.id = e.level_id
       left join activity_types t on t.id = e.type_id
       order by e.starts_at`,
      [user.id],
    )
    return rows.rows
  })

  app.get('/api/events/:id', async (req) => {
    const user = need(req)
    if (user.status !== 'active' && !isStaff(user)) throw Object.assign(new Error('Сначала дождитесь проверки'), { statusCode: 403 })
    const id = Number((req.params as { id: string }).id)
    const event = await db.query(
      `select e.*, d.short, d.name as direction, d.color, l.name as level,
              (select count(*) from event_participants p where p.event_id = e.id and p.signup = 'registered')::int as taken
       from events e join directions d on d.id = e.direction_id join levels l on l.id = e.level_id where e.id = $1`,
      [id],
    )
    if (!event.rows[0]) throw new Error('Мероприятие не найдено')
    const scale = await db.query(
      `select r.name, p.points from point_rules p join roles r on r.id = p.role_id where p.level_id = $1 order by r.sort`,
      [(event.rows[0] as { level_id: number }).level_id],
    )
    const mine = await db.query(`select signup from event_participants where event_id = $1 and user_id = $2`, [id, user.id])
    return { event: event.rows[0], scale: scale.rows, registered: mine.rows[0]?.signup === 'registered' }
  })

  app.post('/api/events/:id/signup', async (req) => {
    const user = need(req)
    if (user.status !== 'active') throw new Error('Запись откроется после проверки')
    const id = Number((req.params as { id: string }).id)
    const event = (await db.query<{ status: string; seats: number | null }>(`select status, seats from events where id = $1`, [id])).rows[0]
    if (!event || event.status !== 'open') throw new Error('Запись закрыта')
    const taken = await db.query<{ n: number }>(`select count(*)::int as n from event_participants where event_id = $1 and signup = 'registered'`, [id])
    if (event.seats && Number(taken.rows[0].n) >= event.seats) throw new Error('Мест больше нет')
    await db.query(
      `insert into event_participants (event_id, user_id, signup) values ($1, $2, 'registered')
       on conflict (event_id, user_id) do update set signup = 'registered'`,
      [id, user.id],
    )
    return { ok: true }
  })

  app.delete('/api/events/:id/signup', async (req) => {
    const user = need(req)
    await db.query(`update event_participants set signup = 'cancelled' where event_id = $1 and user_id = $2 and credited = false`, [
      Number((req.params as { id: string }).id),
      user.id,
    ])
    return { ok: true }
  })

  app.get('/api/tasks', async (req) => {
    const user = need(req)
    if (user.status !== 'active') throw Object.assign(new Error('Сначала дождитесь проверки'), { statusCode: 403 })
    const mine = await db.query(
      `select t.*, a.status, a.comment, d.short, d.color, d.mark
       from task_assignees a join tasks t on t.id = a.task_id join directions d on d.id = t.direction_id
       where a.user_id = $1 order by t.id desc`,
      [user.id],
    )
    const open = await db.query(
      `select t.*, d.short, d.color, d.mark from tasks t join directions d on d.id = t.direction_id
       where t.open_signup = true and not exists (select 1 from task_assignees a where a.task_id = t.id and a.user_id = $1)
       order by t.id desc`,
      [user.id],
    )
    return { mine: mine.rows, open: open.rows }
  })

  app.post('/api/tasks/:id/take', async (req) => {
    const user = need(req)
    await db.query(`insert into task_assignees (task_id, user_id, status) values ($1, $2, 'assigned') on conflict do nothing`, [
      Number((req.params as { id: string }).id),
      user.id,
    ])
    return { ok: true }
  })

  app.post('/api/tasks/:id/done', async (req) => {
    const user = need(req)
    const proof = String((req.body as { proof?: string }).proof ?? '')
    await db.query(`update task_assignees set status = 'review', proof = $3 where task_id = $1 and user_id = $2`, [
      Number((req.params as { id: string }).id),
      user.id,
      proof,
    ])
    return { ok: true }
  })

  app.get('/api/claims', async (req) => {
    const user = need(req)
    const rows = await db.query(
      `select c.*, d.short, l.name as level, r.name as role from claims c
       join directions d on d.id = c.direction_id join levels l on l.id = c.level_id join roles r on r.id = c.role_id
       where c.user_id = $1 order by c.id desc`,
      [user.id],
    )
    return rows.rows
  })

  app.post('/api/claims', async (req) => {
    const user = need(req)
    if (user.status !== 'active') throw new Error('Заявки откроются после проверки')
    const body = req.body as Record<string, string>
    const points = await scalePoints(db, Number(body.levelId), Number(body.roleId))
    const inserted = await db.query<{ id: number }>(
      `insert into claims (user_id, direction_id, title, happened_on, level_id, role_id, description, link, status, suggested_points)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'review', $9) returning id`,
      [user.id, body.directionId, body.title, body.happenedOn, body.levelId, body.roleId, body.description ?? '', body.link ?? '', points],
    )
    return { id: Number(inserted.rows[0].id), points }
  })

  app.post('/api/claims/:id/resubmit', async (req) => {
    const user = need(req)
    const id = Number((req.params as { id: string }).id)
    const body = req.body as Record<string, string>
    const points = await scalePoints(db, Number(body.levelId), Number(body.roleId))
    await db.query(
      `update claims set title = $3, happened_on = $4, level_id = $5, role_id = $6, description = $7, link = $8, status = 'review', comment = '', suggested_points = $9
       where id = $1 and user_id = $2 and status = 'returned'`,
      [id, user.id, body.title, body.happenedOn, body.levelId, body.roleId, body.description ?? '', body.link ?? '', points],
    )
    return { ok: true }
  })

  app.get('/api/rating', async (req) => {
    const user = need(req)
    if (user.status !== 'active' && !isStaff(user)) throw Object.assign(new Error('Сначала дождитесь проверки'), { statusCode: 403 })
    const q = req.query as { period?: string; directionId?: string; group?: string }
    const semester = await activeSemester(db)
    const profile = await db.query<{ group_id: number }>(`select group_id from student_profiles where user_id = $1`, [user.id])
    const rows = await ratingRows(
      db,
      q.period === 'year' ? null : Number(semester.id),
      q.period === 'year' ? semester.year_label : null,
      q.directionId ? Number(q.directionId) : null,
      q.group === 'mine' ? Number(profile.rows[0]?.group_id) : null,
    )
    const staffView = isStaff(user)
    return rows.map((row) => ({
      id: row.id,
      place: row.place,
      points: row.points,
      activities: row.activities,
      group: row.group_code,
      directions: row.directions ?? '',
      name: staffView ? `${row.last_name} ${row.first_name}` : publicName(row.last_name, row.first_name),
      me: row.id === user.id,
    }))
  })

  app.get('/api/shop', async (req) => {
    const user = need(req)
    if (user.status !== 'active') throw Object.assign(new Error('Сначала дождитесь проверки'), { statusCode: 403 })
    const semester = await activeSemester(db)
    const money = await balances(db, user.id, Number(semester.id))
    const items = await db.query(
      `select i.*,
              exists(
                select 1 from orders o
                where o.student_id = $1 and o.item_id = i.id and o.status <> 'cancelled'
                  and (i.limit_period = 'year' or o.created_at >= $2)
              ) as used
       from shop_items i where i.active = true order by i.price`,
      [user.id, semester?.starts_on ?? '1970-01-01'],
    )
    return { wallet: money.wallet, items: items.rows }
  })

  app.post('/api/orders', async (req) => {
    const user = need(req)
    if (user.status !== 'active') throw new Error('Магазин откроется после проверки')
    const semester = await activeSemester(db)
    const body = req.body as { itemId: number; size?: string }
    const id = await purchase(db, { studentId: user.id, itemId: Number(body.itemId), semesterId: Number(semester.id), size: body.size })
    return { id }
  })

  app.get('/api/orders', async (req) => {
    const user = need(req)
    const rows = await db.query(
      `select o.*, i.name from orders o join shop_items i on i.id = o.item_id where o.student_id = $1 order by o.id desc`,
      [user.id],
    )
    return rows.rows
  })

  app.post('/api/orders/:id/cancel', async (req) => {
    const user = need(req)
    await cancelOrder(db, { orderId: Number((req.params as { id: string }).id), actorId: user.id, studentOnly: true })
    return { ok: true }
  })

  app.get('/api/ledger', async (req) => {
    const user = need(req)
    const rows = await db.query(
      `select l.*, d.short, a.email as actor from ledger_entries l
       left join directions d on d.id = l.direction_id
       join users a on a.id = l.actor_id
       where l.student_id = $1 order by l.id desc`,
      [user.id],
    )
    return rows.rows
  })

  app.get('/api/notifications', async (req) => {
    const user = need(req)
    const rows = await db.query(`select * from notifications where user_id = $1 order by id desc limit 50`, [user.id])
    return rows.rows
  })

  app.post('/api/notifications/read', async (req) => {
    const user = need(req)
    await db.query(`update notifications set read = true where user_id = $1`, [user.id])
    return { ok: true }
  })

  app.get('/api/staff/dashboard', async (req) => {
    const user = staff(req)
    const verify = isAdmin(user) ? await db.query<{ n: number }>(`select count(*)::int as n from users where status = 'pending' and email_confirmed = true`) : { rows: [{ n: 0 }] }
    const claims = await db.query<{ n: number }>(
      `select count(*)::int as n from claims where status = 'review' and ($1 or direction_id = any($2::bigint[]))`,
      [isAdmin(user), user.directions],
    )
    const marking = await db.query<{ n: number }>(
      `select count(*)::int as n from events where status = 'marking' and ($1 or direction_id = any($2::bigint[]))`,
      [isAdmin(user), user.directions],
    )
    const orders = isAdmin(user) ? await db.query<{ n: number }>(`select count(*)::int as n from orders where status = 'placed'`) : { rows: [{ n: 0 }] }
    const semester = await activeSemester(db)
    const byDir = await db.query(
      `select d.short, d.color, coalesce(sum(l.rating_delta), 0)::int as points
       from directions d
       left join ledger_entries l on l.direction_id = d.id and l.semester_id = $1
       where d.college_wide = false
       group by d.id
       order by points desc`,
      [semester?.id ?? 0],
    )
    const ranked = semester ? await ratingRows(db, Number(semester.id), null, null, null) : []
    const credits = await db.query<{ n: number }>(
      `select count(*)::int as n from ledger_entries where semester_id = $1 and kind in ('earn', 'special')`,
      [semester?.id ?? 0],
    )
    const exchanges = await db.query<{ n: number }>(`select count(*)::int as n from orders where status <> 'cancelled'`)
    const doneEvents = await db.query<{ n: number }>(`select count(*)::int as n from events where status = 'done'`)
    const readyOrders = isAdmin(user)
      ? await db.query<{ n: number }>(`select count(*)::int as n from orders where status = 'ready'`)
      : { rows: [{ n: 0 }] }
    const upcoming = await db.query(
      `select e.id, e.title, e.starts_at, d.short, d.color
       from events e join directions d on d.id = e.direction_id
       where e.status = 'open' and ($1 or e.direction_id = any($2::bigint[]))
       order by e.starts_at limit 4`,
      [isAdmin(user), user.directions],
    )
    const recent = await db.query(
      `select l.id, l.title, l.kind, l.rating_delta, l.wallet_delta, l.created_at, p.last_name, p.first_name, g.code as group_code, d.short
       from ledger_entries l
       join student_profiles p on p.user_id = l.student_id
       left join groups g on g.id = p.group_id
       left join directions d on d.id = l.direction_id
       order by l.created_at desc, l.id desc limit 5`,
    )
    const markingTitles = await db.query<{ title: string }>(
      `select title from events where status = 'marking' and ($1 or direction_id = any($2::bigint[])) order by starts_at limit 2`,
      [isAdmin(user), user.directions],
    )
    return {
      verify: Number(verify.rows[0].n),
      claims: Number(claims.rows[0].n),
      marking: Number(marking.rows[0].n),
      orders: Number(orders.rows[0].n),
      readyOrders: Number(readyOrders.rows[0].n),
      directions: byDir.rows,
      students: ranked.length,
      credits: Number(credits.rows[0].n),
      exchanges: Number(exchanges.rows[0].n),
      eventsDone: Number(doneEvents.rows[0].n),
      upcoming: upcoming.rows,
      recent: recent.rows,
      markingTitles: markingTitles.rows.map((row) => row.title),
      semester,
    }
  })

  app.get('/api/staff/verify', async (req) => {
    admin(req)
    const rows = await db.query(
      `select u.id, u.email, u.created_at, p.*, g.code as group_code, g.specialty, g.course,
              exists(select 1 from group_roster r where r.group_id = p.group_id and r.full_name = p.last_name || ' ' || p.first_name || case when p.middle_name = '' then '' else ' ' || p.middle_name end) as in_roster,
              (select string_agg(d.short, ', ') from direction_members m join directions d on d.id = m.direction_id where m.user_id = u.id) as directions
       from users u join student_profiles p on p.user_id = u.id left join groups g on g.id = p.group_id
       where u.status = 'pending' and u.email_confirmed = true
       order by u.created_at`,
    )
    return rows.rows
  })

  app.post('/api/staff/verify/:id', async (req) => {
    const user = admin(req)
    const id = Number((req.params as { id: string }).id)
    const body = req.body as { approve: boolean; reason?: string }
    if (body.approve) {
      await db.query(`update users set status = 'active' where id = $1`, [id])
      await notify(db, id, 'Регистрация подтверждена. Можно записываться на мероприятия и подавать заявки.')
      await audit(db, user.id, 'Верификация одобрена', String(id))
    } else {
      if (!body.reason?.trim()) throw new Error('Укажите причину')
      await db.query(`update users set status = 'rejected' where id = $1`, [id])
      await db.query(`update student_profiles set reject_reason = $2 where user_id = $1`, [id, body.reason.trim()])
      await notify(db, id, `Регистрация отклонена: ${body.reason.trim()}`)
      await audit(db, user.id, 'Верификация отклонена', body.reason.trim())
    }
    return { ok: true }
  })

  app.get('/api/staff/claims', async (req) => {
    const user = staff(req)
    const scope = String((req.query as { scope?: string }).scope ?? 'review')
    const statusSql = scope === 'returned' ? `c.status = 'returned'` : scope === 'done' ? `c.status in ('approved', 'rejected')` : scope === 'all' ? 'true' : `c.status = 'review'`
    const rows = await db.query(
      `select c.*, d.short, d.color, l.name as level, r.name as role, p.last_name, p.first_name, g.code as group_code
       from claims c
       join directions d on d.id = c.direction_id
       join levels l on l.id = c.level_id
       join roles r on r.id = c.role_id
       join student_profiles p on p.user_id = c.user_id
       left join groups g on g.id = p.group_id
       where ${statusSql} and ($1 or c.direction_id = any($2::bigint[]))
       order by c.id`,
      [isAdmin(user), user.directions],
    )
    return rows.rows
  })

  app.post('/api/staff/claims/:id', async (req) => {
    const user = staff(req)
    const id = Number((req.params as { id: string }).id)
    const body = req.body as { action: 'approve' | 'return' | 'reject'; comment?: string; levelId?: number; roleId?: number; points?: number }
    const claim = (await db.query<{ user_id: number; direction_id: number; title: string; happened_on: string; status: string; level_id: number; role_id: number }>(
      `select * from claims where id = $1`,
      [id],
    )).rows[0]
    if (!claim || claim.status !== 'review') throw new Error('Заявка уже разобрана')
    if (!ownsDirection(user, Number(claim.direction_id))) throw Object.assign(new Error('Чужое направление'), { statusCode: 403 })
    if (Number(claim.user_id) === user.id) throw new Error('Нельзя проверять свою заявку')
    if (body.action !== 'approve' && !body.comment?.trim()) throw new Error('Нужен комментарий')
    if (body.action === 'approve') {
      const levelId = body.levelId ?? Number(claim.level_id)
      const roleId = body.roleId ?? Number(claim.role_id)
      const points = body.points ?? (await scalePoints(db, levelId, roleId))
      const semester = await semesterForDate(db, dayOf(claim.happened_on))
      await credit(db, {
        studentId: Number(claim.user_id),
        points,
        semesterId: Number(semester.id),
        directionId: Number(claim.direction_id),
        title: claim.title,
        source: `claim:${id}`,
        actorId: user.id,
      })
      await db.query(`update claims set status = 'approved', awarded_points = $2, level_id = $3, role_id = $4, comment = $5 where id = $1`, [
        id,
        points,
        levelId,
        roleId,
        body.comment ?? '',
      ])
      await audit(db, user.id, 'Заявка одобрена', claim.title)
    } else {
      const status = body.action === 'return' ? 'returned' : 'rejected'
      await db.query(`update claims set status = $2, comment = $3 where id = $1`, [id, status, body.comment])
      await notify(db, Number(claim.user_id), `Заявка «${claim.title}»: ${body.comment}`)
      await audit(db, user.id, body.action === 'return' ? 'Заявка возвращена' : 'Заявка отклонена', claim.title)
    }
    return { ok: true }
  })

  app.get('/api/staff/events', async (req) => {
    const user = staff(req)
    const rows = await db.query(
      `select e.*, d.short, d.color, l.name as level,
              (select count(*) from event_participants p where p.event_id = e.id and p.signup = 'registered')::int as taken
       from events e join directions d on d.id = e.direction_id
       join levels l on l.id = e.level_id
       where $1 or e.direction_id = any($2::bigint[]) order by e.starts_at desc`,
      [isAdmin(user), user.directions],
    )
    return rows.rows
  })

  app.post('/api/staff/events', async (req) => {
    const user = staff(req)
    const b = req.body as Record<string, string>
    if (!ownsDirection(user, Number(b.directionId))) throw Object.assign(new Error('Чужое направление'), { statusCode: 403 })
    const row = await db.query<{ id: number }>(
      `insert into events (direction_id, type_id, level_id, title, description, starts_at, place, seats, signup_until, status, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'open', $10) returning id`,
      [b.directionId, b.typeId || null, b.levelId, b.title, b.description ?? '', b.startsAt, b.place ?? '', b.seats || null, b.signupUntil || null, user.id],
    )
    await audit(db, user.id, 'Создано мероприятие', b.title)
    return { id: Number(row.rows[0].id) }
  })

  app.get('/api/staff/events/:id/people', async (req) => {
    const user = staff(req)
    const id = Number((req.params as { id: string }).id)
    const event = (await db.query<{ direction_id: number }>(`select direction_id from events where id = $1`, [id])).rows[0]
    if (!event || !ownsDirection(user, Number(event.direction_id))) throw Object.assign(new Error('Чужое направление'), { statusCode: 403 })
    const rows = await db.query(
      `select p.*, pr.last_name, pr.first_name, g.code as group_code
       from event_participants p
       join student_profiles pr on pr.user_id = p.user_id
       left join groups g on g.id = pr.group_id
       where p.event_id = $1 and p.signup = 'registered'
       order by pr.last_name`,
      [id],
    )
    return rows.rows
  })

  app.post('/api/staff/events/:id/mark', async (req) => {
    const user = staff(req)
    const id = Number((req.params as { id: string }).id)
    const body = req.body as { userId: number; attended: boolean; roleId?: number }
    const event = (await db.query<{ direction_id: number }>(`select direction_id from events where id = $1`, [id])).rows[0]
    if (!ownsDirection(user, Number(event.direction_id))) throw Object.assign(new Error('Чужое направление'), { statusCode: 403 })
    if (body.userId === user.id) throw new Error('Нельзя отмечать себя')
    await db.query(
      `insert into event_participants (event_id, user_id, signup, attended, role_id) values ($1, $2, 'registered', $3, $4)
       on conflict (event_id, user_id) do update set attended = $3, role_id = $4, signup = 'registered'`,
      [id, body.userId, body.attended, body.attended ? body.roleId : null],
    )
    await db.query(`update events set status = 'marking' where id = $1 and status = 'open'`, [id])
    return { ok: true }
  })

  app.post('/api/staff/events/:id/credit', async (req) => {
    const user = staff(req)
    const id = Number((req.params as { id: string }).id)
    const event = (await db.query<{ direction_id: number; level_id: number; title: string; starts_at: string }>(`select * from events where id = $1`, [id])).rows[0]
    if (!ownsDirection(user, Number(event.direction_id))) throw Object.assign(new Error('Чужое направление'), { statusCode: 403 })
    const people = await db.query<{ user_id: number; role_id: number }>(
      `select user_id, role_id from event_participants where event_id = $1 and attended = true and credited = false`,
      [id],
    )
    const semester = await semesterForDate(db, dayOf(event.starts_at))
    let count = 0
    for (const person of people.rows) {
      if (Number(person.user_id) === user.id) continue
      const points = await scalePoints(db, Number(event.level_id), Number(person.role_id))
      await credit(db, {
        studentId: Number(person.user_id),
        points,
        semesterId: Number(semester.id),
        directionId: Number(event.direction_id),
        title: event.title,
        source: `event:${id}`,
        actorId: user.id,
      })
      await db.query(`update event_participants set credited = true where event_id = $1 and user_id = $2`, [id, person.user_id])
      count += 1
    }
    await db.query(`update events set status = 'done' where id = $1`, [id])
    await audit(db, user.id, 'Начислены баллы за мероприятие', `${event.title}: ${count}`)
    return { count }
  })

  app.get('/api/staff/tasks', async (req) => {
    const user = staff(req)
    const rows = await db.query(
      `select t.*, d.short, a.user_id, a.status, a.proof, p.last_name, p.first_name
       from tasks t join directions d on d.id = t.direction_id
       left join task_assignees a on a.task_id = t.id
       left join student_profiles p on p.user_id = a.user_id
       where $1 or t.direction_id = any($2::bigint[])
       order by t.id desc`,
      [isAdmin(user), user.directions],
    )
    return rows.rows
  })

  app.post('/api/staff/tasks', async (req) => {
    const user = staff(req)
    const b = req.body as { directionId: number; title: string; points: number; dueOn?: string; open?: boolean; assigneeIds?: number[] }
    if (!ownsDirection(user, Number(b.directionId))) throw Object.assign(new Error('Чужое направление'), { statusCode: 403 })
    if (b.points < 1 || b.points > 10) throw new Error('Поручение стоит от 1 до 10 баллов')
    const row = await db.query<{ id: number }>(
      `insert into tasks (direction_id, title, points, due_on, open_signup, created_by) values ($1, $2, $3, $4, $5, $6) returning id`,
      [b.directionId, b.title, b.points, b.dueOn || null, Boolean(b.open), user.id],
    )
    for (const assignee of b.assigneeIds ?? []) {
      if (assignee === user.id) throw new Error('Нельзя назначить поручение себе')
      await db.query(`insert into task_assignees (task_id, user_id, status) values ($1, $2, 'assigned')`, [row.rows[0].id, assignee])
      await notify(db, assignee, `Новое поручение: ${b.title}`)
    }
    return { id: Number(row.rows[0].id) }
  })

  app.post('/api/staff/tasks/:id/review', async (req) => {
    const user = staff(req)
    const id = Number((req.params as { id: string }).id)
    const b = req.body as { userId: number; approve: boolean; comment?: string }
    const task = (await db.query<{ direction_id: number; title: string; points: number }>(`select * from tasks where id = $1`, [id])).rows[0]
    if (!ownsDirection(user, Number(task.direction_id))) throw Object.assign(new Error('Чужое направление'), { statusCode: 403 })
    if (b.userId === user.id) throw new Error('Нельзя проверять своё поручение')
    if (b.approve) {
      const semester = await activeSemester(db)
      await credit(db, {
        studentId: b.userId,
        points: Number(task.points),
        semesterId: Number(semester.id),
        directionId: Number(task.direction_id),
        title: task.title,
        source: `task:${id}:${b.userId}`,
        actorId: user.id,
      })
      await db.query(`update task_assignees set status = 'done' where task_id = $1 and user_id = $2`, [id, b.userId])
    } else {
      if (!b.comment?.trim()) throw new Error('Нужен комментарий')
      await db.query(`update task_assignees set status = 'returned', comment = $3 where task_id = $1 and user_id = $2`, [id, b.userId, b.comment])
      await notify(db, b.userId, `Поручение вернули: ${b.comment}`)
    }
    return { ok: true }
  })

  app.get('/api/staff/students', async (req) => {
    const user = staff(req)
    const q = String((req.query as { q?: string }).q ?? '')
    const scopeAll = isAdmin(user) || String((req.query as { scope?: string }).scope ?? '') === 'all'
    const rows = await db.query(
      `select u.id, u.status, u.email, p.last_name, p.first_name, p.middle_name, g.code as group_code
       from users u
       join user_roles ur on ur.user_id = u.id and ur.role = 'student'
       join student_profiles p on p.user_id = u.id left join groups g on g.id = p.group_id
       where u.status <> 'pending' and ($1 = '' or p.last_name ilike '%' || $1 || '%' or g.code ilike '%' || $1 || '%')
         and ($2 or exists (
           select 1 from direction_members m
           where m.user_id = u.id and m.status = 'confirmed' and m.direction_id = any($3::bigint[])
         ))
       order by p.last_name limit 100`,
      [q, scopeAll, user.directions],
    )
    const semester = await activeSemester(db)
    const ranked = semester ? await ratingRows(db, Number(semester.id), null, null, null) : []
    const byId = new Map(ranked.map((row) => [row.id, row]))
    const out: ({ id: number; last_name: string; rating: number; wallet: number; place: number | null; activities: number; directions: string } & Record<string, unknown>)[] = []
    for (const row of rows.rows as { id: number; last_name: string }[]) {
      const money = semester ? await balances(db, Number(row.id), Number(semester.id)) : { rating: 0, wallet: 0 }
      const place = byId.get(Number(row.id))
      out.push({ ...row, rating: money.rating, wallet: money.wallet, place: place?.place ?? null, activities: place?.activities ?? 0, directions: place?.directions ?? '' })
    }
    out.sort((a, b) => b.rating - a.rating || a.last_name.localeCompare(b.last_name, 'ru'))
    return out
  })

  app.get('/api/staff/students/:id', async (req) => {
    staff(req)
    const id = Number((req.params as { id: string }).id)
    const profile = await db.query(
      `select u.email, u.status, p.*, g.code as group_code from users u join student_profiles p on p.user_id = u.id left join groups g on g.id = p.group_id where u.id = $1`,
      [id],
    )
    const semester = await activeSemester(db)
    const money = await balances(db, id, Number(semester.id))
    const ledger = await db.query(`select * from ledger_entries where student_id = $1 order by id desc`, [id])
    return { profile: profile.rows[0], ...money, ledger: ledger.rows }
  })

  app.get('/api/staff/ledger', async (req) => {
    const user = staff(req)
    const scopeAll = isAdmin(user) || String((req.query as { scope?: string }).scope ?? '') === 'all'
    const rows = await db.query(
      `select l.*, p.last_name, p.first_name, g.code as group_code, d.short
       from ledger_entries l
       join student_profiles p on p.user_id = l.student_id
       left join groups g on g.id = p.group_id
       left join directions d on d.id = l.direction_id
       where $1 or l.direction_id = any($2::bigint[])
       order by l.id desc limit 200`,
      [scopeAll, user.directions],
    )
    return rows.rows
  })

  app.post('/api/staff/ledger/:id/reverse', async (req) => {
    const user = staff(req)
    const id = Number((req.params as { id: string }).id)
    const reason = String((req.body as { reason?: string }).reason ?? '')
    const entry = (await db.query<{ direction_id: number | null; actor_id: number }>(`select direction_id, actor_id from ledger_entries where id = $1`, [id])).rows[0]
    if (!entry) throw new Error('Запись не найдена')
    if (!isAdmin(user) && (entry.direction_id == null || !user.directions.includes(Number(entry.direction_id)))) {
      throw Object.assign(new Error('Чужое направление'), { statusCode: 403 })
    }
    await reverse(db, { entryId: id, reason, actorId: user.id })
    await audit(db, user.id, 'Отмена начисления', reason)
    return { ok: true }
  })

  app.post('/api/staff/special', async (req) => {
    const user = admin(req)
    const b = req.body as { studentId: number; points: number; directionId?: number; title: string; reason: string }
    const semester = await activeSemester(db)
    if (!semester) throw new Error('Семестр закрыт')
    const id = await credit(db, {
      studentId: Number(b.studentId),
      points: Number(b.points),
      semesterId: Number(semester.id),
      directionId: b.directionId ? Number(b.directionId) : null,
      title: b.title,
      source: `special:${Date.now()}:${b.studentId}`,
      actorId: user.id,
      kind: 'special',
      reason: b.reason,
    })
    await audit(db, user.id, 'Особое начисление', b.reason)
    return { id }
  })

  app.get('/api/staff/results', async (req) => {
    staff(req)
    const semester = await activeSemester(db)
    const overall = await ratingRows(db, Number(semester.id), null, null, null)
    const directions = await db.query<{ id: number; short: string }>(`select id, short from directions where college_wide = false order by id`)
    const byDirection = []
    for (const direction of directions.rows) {
      const rows = await ratingRows(db, Number(semester.id), null, Number(direction.id), null)
      byDirection.push({ direction: direction.short, rows: rows.slice(0, 3) })
    }
    return { semester, overall: overall.slice(0, 10), byDirection }
  })

  app.get('/api/staff/results.xlsx', async (req, reply) => {
    staff(req)
    const semester = await activeSemester(db)
    const rows = await ratingRows(db, Number(semester.id), null, null, null)
    const book = new ExcelJS.Workbook()
    const sheet = book.addWorksheet('Итоги')
    sheet.addRow(['Место', 'Фамилия', 'Имя', 'Группа', 'Баллы', 'Активностей'])
    for (const row of rows) sheet.addRow([row.place, row.last_name, row.first_name, row.group_code, row.points, row.activities])
    const buffer = await book.xlsx.writeBuffer()
    reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    reply.header('content-disposition', 'attachment; filename="itogi.xlsx"')
    return reply.send(Buffer.from(buffer))
  })

  app.post('/api/staff/semesters/close', async (req) => {
    const user = admin(req)
    const semester = await activeSemester(db)
    if (semester.status === 'closed') throw new Error('Семестр уже закрыт')
    const rows = await ratingRows(db, Number(semester.id), null, null, null)
    for (const row of rows) {
      await db.query(`insert into semester_results (semester_id, user_id, place, points) values ($1, $2, $3, $4) on conflict do nothing`, [
        semester.id,
        row.id,
        row.place,
        row.points,
      ])
    }
    await db.query(`update semesters set status = 'closed' where id = $1`, [semester.id])
    await audit(db, user.id, 'Семестр закрыт', semester.title)
    return { ok: true }
  })

  app.get('/api/staff/orders', async (req) => {
    admin(req)
    const rows = await db.query(
      `select o.*, i.name, p.last_name, p.first_name, g.code as group_code
       from orders o join shop_items i on i.id = o.item_id
       join student_profiles p on p.user_id = o.student_id
       left join groups g on g.id = p.group_id
       order by o.id desc`,
    )
    return rows.rows
  })

  app.post('/api/staff/orders/:id', async (req) => {
    const user = admin(req)
    const id = Number((req.params as { id: string }).id)
    const status = String((req.body as { status: string }).status)
    if (!['ready', 'issued', 'cancelled'].includes(status)) throw new Error('Неизвестный статус')
    if (status === 'cancelled') {
      await cancelOrder(db, { orderId: id, actorId: user.id, studentOnly: false })
    } else {
      const order = (await db.query<{ student_id: number; name: string }>(
        `select o.student_id, i.name from orders o join shop_items i on i.id = o.item_id where o.id = $1`,
        [id],
      )).rows[0]
      await db.query(`update orders set status = $2 where id = $1`, [id, status])
      if (status === 'ready') await notify(db, Number(order.student_id), `Заказ «${order.name}» готов к выдаче`)
    }
    await audit(db, user.id, 'Статус заказа', `${id} ${status}`)
    return { ok: true }
  })

  app.get('/api/staff/shop', async (req) => {
    admin(req)
    return (await db.query(`select * from shop_items order by price`)).rows
  })

  app.post('/api/staff/shop', async (req) => {
    const user = admin(req)
    const b = req.body as Record<string, string | number | boolean | null>
    if (b.id) {
      await db.query(
        `update shop_items set name = $2, price = $3, stock = $4, active = $5, limit_count = $6 where id = $1`,
        [b.id, b.name, b.price, b.stock, b.active, b.limitCount],
      )
    } else {
      await db.query(`insert into shop_items (name, price, stock, limit_count, limit_period, active) values ($1, $2, $3, $4, 'semester', true)`, [
        b.name,
        b.price,
        b.stock,
        b.limitCount ?? null,
      ])
    }
    await audit(db, user.id, 'Магазин изменён', String(b.name))
    return { ok: true }
  })

  app.get('/api/staff/semesters', async (req) => {
    staff(req)
    return (await db.query(`select * from semesters order by starts_on desc`)).rows
  })

  app.get('/api/staff/audit', async (req) => {
    admin(req)
    return (await db.query(`select a.*, u.email from audit_log a join users u on u.id = a.actor_id order by a.id desc limit 200`)).rows
  })

  app.get('/api/staff/people', async (req) => {
    admin(req)
    return (
      await db.query(
        `select u.id, u.email, array_agg(r.role) as roles from users u join user_roles r on r.user_id = u.id
         where r.role in ('admin', 'moderator') group by u.id order by u.email`,
      )
    ).rows
  })

  app.post('/api/staff/scale', async (req) => {
    const user = admin(req)
    const b = req.body as { levelId: number; roleId: number; points: number }
    await db.query(`update point_rules set points = $3 where level_id = $1 and role_id = $2`, [b.levelId, b.roleId, b.points])
    await audit(db, user.id, 'Шкала изменена', `${b.levelId}/${b.roleId} → ${b.points}`)
    return { ok: true }
  })

  app.post('/api/claims/:id/files', async (req) => {
    const user = need(req)
    const id = Number((req.params as { id: string }).id)
    const claim = (await db.query<{ user_id: number }>(`select user_id from claims where id = $1`, [id])).rows[0]
    if (!claim || Number(claim.user_id) !== user.id) throw Object.assign(new Error('Чужая заявка'), { statusCode: 403 })
    const file = await req.file()
    if (!file) throw new Error('Файл не получен')
    const dir = join(root, '..', 'data', 'uploads')
    await mkdir(dir, { recursive: true })
    const stored = `${id}-${Date.now()}-${file.filename}`
    await writeFile(join(dir, stored), await file.toBuffer())
    await db.query(`insert into claim_files (claim_id, filename, stored) values ($1, $2, $3)`, [id, file.filename, stored])
    return { ok: true }
  })

  const webDist = join(root, '..', '..', 'web', 'dist')
  try {
    await app.register(fastifyStatic, { root: webDist, wildcard: false })
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/assets/')) return reply.code(404).send({ error: 'Не найдено' })
      return reply.sendFile('index.html')
    })
  } catch {
    // dist appears after the web build
  }

  return app
}

async function semesterForDate(db: Db, day: string) {
  const row = await db.query<{ id: number; status: string }>(
    `select id, status from semesters
     where starts_on <= $1::date and (ends_on + late_days) >= $1::date and status <> 'closed'
     order by starts_on desc limit 1`,
    [day],
  )
  if (row.rows[0]) return row.rows[0]
  return activeSemester(db)
}

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null
  }
}
