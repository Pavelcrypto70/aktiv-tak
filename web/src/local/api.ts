import { audit, checkPassword, createSession, currentUser, dropSession, hashPassword, isAdmin, isStaff, newToken, notify, type SessionUser } from './auth'
import { openDb, type Db } from './db'
import { balances, cancelOrder, credit, purchase, reverse, scalePoints, yearRating } from './points'
import { migrate } from './schema'
import { seed } from './seed'

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let booted: Promise<Db> | null = null

async function bootDb() {
  const db = await openDb()
  const prepare = async () => {
    await migrate(db)
    await seed(db)
    return db
  }
  if (navigator.locks?.request) return navigator.locks.request('aktiv-tak-demo', prepare)
  return prepare()
}

async function dbReady() {
  if (!booted) {
    booted = bootDb().catch((error) => {
      booted = null
      throw error
    })
  }
  return booted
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

function publicName(last: string, first: string) {
  return `${first} ${last.slice(0, 1)}.`
}

async function activeSemester(db: Db) {
  const row = await db.query<{ id: number; title: string; starts_on: string; ends_on: string; year_label: string; status: string; late_days: number }>(
    `select * from semesters where status in ('active', 'closing') order by starts_on desc limit 1`,
  )
  return row.rows[0]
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

async function ratingRows(db: Db, semesterId: number | null, yearLabel: string | null, directionId: number | null, groupId: number | null) {
  const rows = await db.query<{
    id: number
    last_name: string
    first_name: string
    group_code: string
    points: number
    activities: number
    directions: string | null
  }>(
    `select u.id, p.last_name, p.first_name, g.code as group_code,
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
     group by u.id, p.last_name, p.first_name, g.code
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

function need(user: SessionUser | null) {
  if (!user) throw new HttpError(401, 'Нужно войти')
  return user
}

function staff(user: SessionUser | null) {
  const current = need(user)
  if (!isStaff(current)) throw new HttpError(403, 'Недостаточно прав')
  return current
}

function admin(user: SessionUser | null) {
  const current = need(user)
  if (!isAdmin(current)) throw new HttpError(403, 'Только администратор')
  return current
}

function ownsDirection(user: SessionUser, directionId: number) {
  return isAdmin(user) || user.directions.includes(directionId)
}

function match(path: string, pattern: string) {
  const left = path.split('/').filter(Boolean)
  const right = pattern.split('/').filter(Boolean)
  if (left.length !== right.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < right.length; i++) {
    if (right[i].startsWith(':')) params[right[i].slice(1)] = left[i]
    else if (right[i] !== left[i]) return null
  }
  return params
}

async function readBody(init?: RequestInit) {
  if (!init?.body) return {}
  if (init.body instanceof FormData) return init.body
  if (typeof init.body === 'string') return JSON.parse(init.body) as Record<string, unknown>
  return {}
}

export async function localApi(path: string, init?: RequestInit): Promise<unknown> {
  const db = await dbReady()
  const user = await currentUser(db)
  const url = new URL(path, 'https://local.invalid')
  const route = url.pathname
  const method = (init?.method ?? 'GET').toUpperCase()
  const query = Object.fromEntries(url.searchParams.entries())
  const body = await readBody(init)

  if (method === 'GET' && route === '/api/meta') {
    const [groups, directions, levels, roles, types, semester] = await Promise.all([
      db.query(`select id, code, specialty, course from groups where archived = false order by code`),
      db.query(`select id, name, short, mark, color, college_wide from directions order by id`),
      db.query(`select id, name from levels order by sort`),
      db.query(`select id, name from roles order by sort`),
      db.query(`select id, name from activity_types order by name`),
      activeSemester(db),
    ])
    return { groups: groups.rows, directions: directions.rows, levels: levels.rows, roles: roles.rows, types: types.rows, semester }
  }

  if (method === 'GET' && route === '/api/scale') {
    const rules = await db.query(
      `select l.name as level, r.name as role, p.points, l.sort as ls, r.sort as rs
       from point_rules p join levels l on l.id = p.level_id join roles r on r.id = p.role_id
       order by l.sort, r.sort`,
    )
    const special = await db.query(`select s.name, s.points, d.short from special_rules s join directions d on d.id = s.direction_id order by s.id`)
    return { rules: rules.rows, special: special.rows }
  }

  if (method === 'POST' && route === '/api/auth/login') {
    const data = body as { email?: string; password?: string }
    const row = await db.query<{ id: number; password_hash: string; status: string }>(`select id, password_hash, status from users where email = $1`, [
      String(data.email ?? '').trim().toLowerCase(),
    ])
    const found = row.rows[0]
    const ok = found ? await checkPassword(String(data.password ?? ''), found.password_hash) : false
    if (!found || !ok) throw new HttpError(401, 'Неверная почта или пароль')
    if (found.status === 'blocked') throw new HttpError(403, 'Аккаунт заблокирован')
    await createSession(db, Number(found.id))
    return { ok: true }
  }

  if (method === 'POST' && route === '/api/auth/logout') {
    await dropSession(db)
    return { ok: true }
  }

  if (method === 'POST' && route === '/api/auth/register') {
    const data = body as Record<string, string | string[] | boolean | number>
    const email = String(data.email ?? '').trim().toLowerCase()
    const password = String(data.password ?? '')
    if (!email.includes('@') || password.length < 8) throw new HttpError(400, 'Укажите почту и пароль не короче 8 символов')
    if (!data.consent) throw new HttpError(400, 'Нужно согласие на обработку данных')
    const birth = String(data.birthDate ?? '')
    const age = (Date.now() - new Date(birth).getTime()) / (365.25 * 24 * 3600 * 1000)
    if (age < 18 && !data.parentConsent) throw new HttpError(400, 'Для несовершеннолетнего нужно согласие родителя')
    const exists = await db.query(`select id from users where email = $1`, [email])
    if (exists.rows[0]) throw new HttpError(400, 'Эта почта уже зарегистрирована')
    const inserted = await db.query<{ id: number }>(
      `insert into users (email, password_hash, status, email_confirmed) values ($1, $2, 'pending', false) returning id`,
      [email, await hashPassword(password)],
    )
    const id = Number(inserted.rows[0].id)
    await db.query(`insert into user_roles (user_id, role) values ($1, 'student')`, [id])
    await db.query(
      `insert into student_profiles (user_id, last_name, first_name, middle_name, birth_date, phone, group_id, consent, parent_consent)
       values ($1, $2, $3, $4, $5, $6, $7, true, $8)`,
      [id, data.lastName, data.firstName, data.middleName ?? '', birth, data.phone ?? '', Number(data.groupId), Boolean(data.parentConsent)],
    )
    const dirs = Array.isArray(data.directionIds) ? data.directionIds : []
    for (const directionId of dirs) {
      await db.query(`insert into direction_members (user_id, direction_id, status) values ($1, $2, 'pending')`, [id, Number(directionId)])
    }
    const token = newToken()
    await db.query(`insert into mail_tokens (token, user_id, kind, expires_at) values ($1, $2, 'confirm', now() + interval '2 days')`, [token, id])
    return { ok: true, confirmToken: token }
  }

  if (method === 'POST' && route === '/api/auth/confirm') {
    const token = String((body as { token?: string }).token ?? '')
    const row = await db.query<{ user_id: number }>(`select user_id from mail_tokens where token = $1 and kind = 'confirm' and expires_at > now()`, [token])
    if (!row.rows[0]) throw new HttpError(400, 'Ссылка недействительна')
    await db.query(`update users set email_confirmed = true where id = $1`, [row.rows[0].user_id])
    await db.query(`delete from mail_tokens where token = $1`, [token])
    await notify(db, Number(row.rows[0].user_id), 'Почта подтверждена. Заявка ждёт проверки колледжем.')
    return { ok: true }
  }

  if (method === 'POST' && route === '/api/auth/forgot') {
    const email = String((body as { email?: string }).email ?? '').trim().toLowerCase()
    const row = await db.query<{ id: number }>(`select id from users where email = $1`, [email])
    if (!row.rows[0]) return { ok: true }
    const token = newToken()
    await db.query(`insert into mail_tokens (token, user_id, kind, expires_at) values ($1, $2, 'reset', now() + interval '2 hours')`, [token, row.rows[0].id])
    return { ok: true, resetToken: token }
  }

  if (method === 'POST' && route === '/api/auth/reset') {
    const data = body as { token?: string; password?: string }
    if (!data.password || data.password.length < 8) throw new HttpError(400, 'Пароль не короче 8 символов')
    const row = await db.query<{ user_id: number }>(`select user_id from mail_tokens where token = $1 and kind = 'reset' and expires_at > now()`, [data.token])
    if (!row.rows[0]) throw new HttpError(400, 'Ссылка недействительна')
    await db.query(`update users set password_hash = $1 where id = $2`, [await hashPassword(data.password), row.rows[0].user_id])
    await db.query(`delete from mail_tokens where token = $1`, [data.token])
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/me') {
    if (!user) throw new HttpError(401, 'Нужно войти')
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
      const mine = rows.find((row) => row.id === user.id)
      place = mine?.place ?? null
      const ahead = rows.filter((row) => mine && row.points > mine.points).at(-1)
      gap = ahead && mine ? ahead.points - mine.points : 0
    }
    const unread = await db.query<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and read = false`, [user.id])
    return { user, profile: profile.rows[0] ?? null, memberships: memberships.rows, semester, ...money, year, place, total, gap, activities: Number(acts.rows[0].n), unread: Number(unread.rows[0].n) }
  }

  if (method === 'GET' && route === '/api/home') {
    const current = need(user)
    if (current.status !== 'active') return { locked: true }
    const events = await db.query(
      `select e.id, e.title, e.starts_at, e.place, d.short, d.color
       from event_participants p join events e on e.id = p.event_id join directions d on d.id = e.direction_id
       where p.user_id = $1 and p.signup = 'registered' and e.starts_at >= now() - interval '1 day'
       order by e.starts_at limit 3`,
      [current.id],
    )
    const ledger = await db.query(
      `select l.id, l.title, l.rating_delta, l.wallet_delta, l.kind, l.created_at, d.short
       from ledger_entries l left join directions d on d.id = l.direction_id
       where l.student_id = $1 and l.kind not in ('purchase', 'refund')
       order by l.created_at desc, l.id desc limit 5`,
      [current.id],
    )
    const claims = await db.query<{ n: number }>(`select count(*)::int as n from claims where user_id = $1 and status = 'review'`, [current.id])
    const tasks = await db.query<{ n: number }>(`select count(*)::int as n from task_assignees where user_id = $1 and status = 'returned'`, [current.id])
    return { events: events.rows, ledger: ledger.rows, claims: Number(claims.rows[0].n), tasks: Number(tasks.rows[0].n) }
  }

  if (method === 'GET' && route === '/api/events') {
    const current = need(user)
    if (current.status !== 'active' && !isStaff(current)) throw new HttpError(403, 'Сначала дождитесь проверки')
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
      [current.id],
    )
    return rows.rows
  }

  const eventOne = match(route, '/api/events/:id')
  if (method === 'GET' && eventOne) {
    const current = need(user)
    if (current.status !== 'active' && !isStaff(current)) throw new HttpError(403, 'Сначала дождитесь проверки')
    const id = Number(eventOne.id)
    const event = await db.query(
      `select e.*, d.short, d.name as direction, d.color, l.name as level,
              (select count(*) from event_participants p where p.event_id = e.id and p.signup = 'registered')::int as taken
       from events e join directions d on d.id = e.direction_id join levels l on l.id = e.level_id where e.id = $1`,
      [id],
    )
    if (!event.rows[0]) throw new Error('Мероприятие не найдено')
    const scale = await db.query(`select r.name, p.points from point_rules p join roles r on r.id = p.role_id where p.level_id = $1 order by r.sort`, [
      (event.rows[0] as { level_id: number }).level_id,
    ])
    const mine = await db.query<{ signup: string }>(`select signup from event_participants where event_id = $1 and user_id = $2`, [id, current.id])
    return { event: event.rows[0], scale: scale.rows, registered: mine.rows[0]?.signup === 'registered' }
  }

  const signup = match(route, '/api/events/:id/signup')
  if (signup && method === 'POST') {
    const current = need(user)
    if (current.status !== 'active') throw new Error('Запись откроется после проверки')
    const id = Number(signup.id)
    const event = (await db.query<{ status: string; seats: number | null }>(`select status, seats from events where id = $1`, [id])).rows[0]
    if (!event || event.status !== 'open') throw new Error('Запись закрыта')
    const taken = await db.query<{ n: number }>(`select count(*)::int as n from event_participants where event_id = $1 and signup = 'registered'`, [id])
    if (event.seats && Number(taken.rows[0].n) >= event.seats) throw new Error('Мест больше нет')
    await db.query(
      `insert into event_participants (event_id, user_id, signup) values ($1, $2, 'registered')
       on conflict (event_id, user_id) do update set signup = 'registered'`,
      [id, current.id],
    )
    return { ok: true }
  }
  if (signup && method === 'DELETE') {
    const current = need(user)
    await db.query(`update event_participants set signup = 'cancelled' where event_id = $1 and user_id = $2 and credited = false`, [Number(signup.id), current.id])
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/tasks') {
    const current = need(user)
    if (current.status !== 'active') throw new HttpError(403, 'Сначала дождитесь проверки')
    const mine = await db.query(
      `select t.*, a.status, a.comment, d.short, d.color, d.mark
       from task_assignees a join tasks t on t.id = a.task_id join directions d on d.id = t.direction_id
       where a.user_id = $1 order by t.id desc`,
      [current.id],
    )
    const open = await db.query(
      `select t.*, d.short, d.color, d.mark from tasks t join directions d on d.id = t.direction_id
       where t.open_signup = true and not exists (select 1 from task_assignees a where a.task_id = t.id and a.user_id = $1)
       order by t.id desc`,
      [current.id],
    )
    return { mine: mine.rows, open: open.rows }
  }

  const taskTake = match(route, '/api/tasks/:id/take')
  if (method === 'POST' && taskTake) {
    const current = need(user)
    await db.query(`insert into task_assignees (task_id, user_id, status) values ($1, $2, 'assigned') on conflict do nothing`, [Number(taskTake.id), current.id])
    return { ok: true }
  }
  const taskDone = match(route, '/api/tasks/:id/done')
  if (method === 'POST' && taskDone) {
    const current = need(user)
    await db.query(`update task_assignees set status = 'review', proof = $3 where task_id = $1 and user_id = $2`, [
      Number(taskDone.id),
      current.id,
      String((body as { proof?: string }).proof ?? ''),
    ])
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/claims') {
    const current = need(user)
    const rows = await db.query(
      `select c.*, d.short, l.name as level, r.name as role from claims c
       join directions d on d.id = c.direction_id join levels l on l.id = c.level_id join roles r on r.id = c.role_id
       where c.user_id = $1 order by c.id desc`,
      [current.id],
    )
    return rows.rows
  }

  if (method === 'POST' && route === '/api/claims') {
    const current = need(user)
    if (current.status !== 'active') throw new Error('Заявки откроются после проверки')
    const data = body as Record<string, string>
    const points = await scalePoints(db, Number(data.levelId), Number(data.roleId))
    const inserted = await db.query<{ id: number }>(
      `insert into claims (user_id, direction_id, title, happened_on, level_id, role_id, description, link, status, suggested_points)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'review', $9) returning id`,
      [current.id, data.directionId, data.title, data.happenedOn, data.levelId, data.roleId, data.description ?? '', data.link ?? '', points],
    )
    return { id: Number(inserted.rows[0].id), points }
  }

  const resubmit = match(route, '/api/claims/:id/resubmit')
  if (method === 'POST' && resubmit) {
    const current = need(user)
    const data = body as Record<string, string>
    const points = await scalePoints(db, Number(data.levelId), Number(data.roleId))
    await db.query(
      `update claims set title = $3, happened_on = $4, level_id = $5, role_id = $6, description = $7, link = $8, status = 'review', comment = '', suggested_points = $9
       where id = $1 and user_id = $2 and status = 'returned'`,
      [Number(resubmit.id), current.id, data.title, data.happenedOn, data.levelId, data.roleId, data.description ?? '', data.link ?? '', points],
    )
    return { ok: true }
  }

  const claimFile = match(route, '/api/claims/:id/files')
  if (method === 'POST' && claimFile) {
    const current = need(user)
    const id = Number(claimFile.id)
    const claim = (await db.query<{ user_id: number }>(`select user_id from claims where id = $1`, [id])).rows[0]
    if (!claim || Number(claim.user_id) !== current.id) throw new HttpError(403, 'Чужая заявка')
    const form = body instanceof FormData ? body : null
    const file = form?.get('file')
    if (!(file instanceof File)) throw new Error('Файл не получен')
    await db.query(`insert into claim_files (claim_id, filename, stored) values ($1, $2, $3)`, [id, file.name, file.name])
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/rating') {
    const current = need(user)
    if (current.status !== 'active' && !isStaff(current)) throw new HttpError(403, 'Сначала дождитесь проверки')
    const semester = await activeSemester(db)
    const profile = await db.query<{ group_id: number }>(`select group_id from student_profiles where user_id = $1`, [current.id])
    const rows = await ratingRows(
      db,
      query.period === 'year' ? null : Number(semester.id),
      query.period === 'year' ? semester.year_label : null,
      query.directionId ? Number(query.directionId) : null,
      query.group === 'mine' ? Number(profile.rows[0]?.group_id) : null,
    )
    const staffView = isStaff(current)
    return rows.map((row) => ({
      id: row.id,
      place: row.place,
      points: row.points,
      activities: row.activities,
      group: row.group_code,
      directions: row.directions ?? '',
      name: staffView ? `${row.last_name} ${row.first_name}` : publicName(row.last_name, row.first_name),
      me: row.id === current.id,
    }))
  }

  if (method === 'GET' && route === '/api/shop') {
    const current = need(user)
    if (current.status !== 'active') throw new HttpError(403, 'Сначала дождитесь проверки')
    const semester = await activeSemester(db)
    const money = await balances(db, current.id, Number(semester.id))
    const items = await db.query(
      `select i.*,
              exists(
                select 1 from orders o
                where o.student_id = $1 and o.item_id = i.id and o.status <> 'cancelled'
                  and (i.limit_period = 'year' or o.created_at >= $2)
              ) as used
       from shop_items i where i.active = true order by i.price`,
      [current.id, semester?.starts_on ?? '1970-01-01'],
    )
    return { wallet: money.wallet, items: items.rows }
  }

  if (method === 'POST' && route === '/api/orders') {
    const current = need(user)
    if (current.status !== 'active') throw new Error('Магазин откроется после проверки')
    const semester = await activeSemester(db)
    const data = body as { itemId: number; size?: string }
    const id = await purchase(db, { studentId: current.id, itemId: Number(data.itemId), semesterId: Number(semester.id), size: data.size })
    return { id }
  }

  if (method === 'GET' && route === '/api/orders') {
    const current = need(user)
    return (await db.query(`select o.*, i.name from orders o join shop_items i on i.id = o.item_id where o.student_id = $1 order by o.id desc`, [current.id])).rows
  }

  const orderCancel = match(route, '/api/orders/:id/cancel')
  if (method === 'POST' && orderCancel) {
    const current = need(user)
    await cancelOrder(db, { orderId: Number(orderCancel.id), actorId: current.id, studentOnly: true })
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/ledger') {
    const current = need(user)
    return (
      await db.query(
        `select l.*, d.short, a.email as actor from ledger_entries l
         left join directions d on d.id = l.direction_id
         join users a on a.id = l.actor_id
         where l.student_id = $1 order by l.id desc`,
        [current.id],
      )
    ).rows
  }

  if (method === 'GET' && route === '/api/notifications') {
    const current = need(user)
    return (await db.query(`select * from notifications where user_id = $1 order by id desc limit 50`, [current.id])).rows
  }

  if (method === 'POST' && route === '/api/notifications/read') {
    const current = need(user)
    await db.query(`update notifications set read = true where user_id = $1`, [current.id])
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/staff/dashboard') {
    const current = staff(user)
    const verify = isAdmin(current) ? await db.query<{ n: number }>(`select count(*)::int as n from users where status = 'pending' and email_confirmed = true`) : { rows: [{ n: 0 }] }
    const claims = await db.query<{ n: number }>(`select count(*)::int as n from claims where status = 'review' and ($1 or direction_id = any($2::bigint[]))`, [isAdmin(current), current.directions])
    const marking = await db.query<{ n: number }>(`select count(*)::int as n from events where status = 'marking' and ($1 or direction_id = any($2::bigint[]))`, [isAdmin(current), current.directions])
    const orders = isAdmin(current) ? await db.query<{ n: number }>(`select count(*)::int as n from orders where status = 'placed'`) : { rows: [{ n: 0 }] }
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
    const credits = await db.query<{ n: number }>(`select count(*)::int as n from ledger_entries where semester_id = $1 and kind in ('earn', 'special')`, [semester?.id ?? 0])
    const exchanges = await db.query<{ n: number }>(`select count(*)::int as n from orders where status <> 'cancelled'`)
    const doneEvents = await db.query<{ n: number }>(`select count(*)::int as n from events where status = 'done'`)
    const readyOrders = isAdmin(current) ? await db.query<{ n: number }>(`select count(*)::int as n from orders where status = 'ready'`) : { rows: [{ n: 0 }] }
    const upcoming = await db.query(
      `select e.id, e.title, e.starts_at, d.short, d.color
       from events e join directions d on d.id = e.direction_id
       where e.status = 'open' and ($1 or e.direction_id = any($2::bigint[]))
       order by e.starts_at limit 4`,
      [isAdmin(current), current.directions],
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
      [isAdmin(current), current.directions],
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
  }

  if (method === 'GET' && route === '/api/staff/verify') {
    admin(user)
    return (
      await db.query(
        `select u.id, u.email, u.created_at, p.*, g.code as group_code, g.specialty, g.course,
                exists(select 1 from group_roster r where r.group_id = p.group_id and r.full_name = p.last_name || ' ' || p.first_name || case when p.middle_name = '' then '' else ' ' || p.middle_name end) as in_roster,
                (select string_agg(d.short, ', ') from direction_members m join directions d on d.id = m.direction_id where m.user_id = u.id) as directions
         from users u join student_profiles p on p.user_id = u.id left join groups g on g.id = p.group_id
         where u.status = 'pending' and u.email_confirmed = true
         order by u.created_at`,
      )
    ).rows
  }

  const verifyOne = match(route, '/api/staff/verify/:id')
  if (method === 'POST' && verifyOne) {
    const current = admin(user)
    const id = Number(verifyOne.id)
    const data = body as { approve: boolean; reason?: string }
    if (data.approve) {
      await db.query(`update users set status = 'active' where id = $1`, [id])
      await notify(db, id, 'Регистрация подтверждена. Можно записываться на мероприятия и подавать заявки.')
      await audit(db, current.id, 'Верификация одобрена', String(id))
    } else {
      if (!data.reason?.trim()) throw new Error('Укажите причину')
      await db.query(`update users set status = 'rejected' where id = $1`, [id])
      await db.query(`update student_profiles set reject_reason = $2 where user_id = $1`, [id, data.reason.trim()])
      await notify(db, id, `Регистрация отклонена: ${data.reason.trim()}`)
      await audit(db, current.id, 'Верификация отклонена', data.reason.trim())
    }
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/staff/claims') {
    const current = staff(user)
    const scope = query.scope ?? 'review'
    const statusSql = scope === 'returned' ? `c.status = 'returned'` : scope === 'done' ? `c.status in ('approved', 'rejected')` : scope === 'all' ? 'true' : `c.status = 'review'`
    return (
      await db.query(
        `select c.*, d.short, d.color, l.name as level, r.name as role, p.last_name, p.first_name, g.code as group_code
         from claims c
         join directions d on d.id = c.direction_id
         join levels l on l.id = c.level_id
         join roles r on r.id = c.role_id
         join student_profiles p on p.user_id = c.user_id
         left join groups g on g.id = p.group_id
         where ${statusSql} and ($1 or c.direction_id = any($2::bigint[]))
         order by c.id`,
        [isAdmin(current), current.directions],
      )
    ).rows
  }

  const claimReview = match(route, '/api/staff/claims/:id')
  if (method === 'POST' && claimReview) {
    const current = staff(user)
    const id = Number(claimReview.id)
    const data = body as { action: 'approve' | 'return' | 'reject'; comment?: string; levelId?: number; roleId?: number; points?: number }
    const claim = (await db.query<{ user_id: number; direction_id: number; title: string; happened_on: string; status: string; level_id: number; role_id: number }>(`select * from claims where id = $1`, [id])).rows[0]
    if (!claim || claim.status !== 'review') throw new Error('Заявка уже разобрана')
    if (!ownsDirection(current, Number(claim.direction_id))) throw new HttpError(403, 'Чужое направление')
    if (Number(claim.user_id) === current.id) throw new Error('Нельзя проверять свою заявку')
    if (data.action !== 'approve' && !data.comment?.trim()) throw new Error('Нужен комментарий')
    if (data.action === 'approve') {
      const levelId = data.levelId ?? Number(claim.level_id)
      const roleId = data.roleId ?? Number(claim.role_id)
      const points = data.points ?? (await scalePoints(db, levelId, roleId))
      const semester = await semesterForDate(db, dayOf(claim.happened_on))
      await credit(db, {
        studentId: Number(claim.user_id),
        points,
        semesterId: Number(semester.id),
        directionId: Number(claim.direction_id),
        title: claim.title,
        source: `claim:${id}`,
        actorId: current.id,
      })
      await db.query(`update claims set status = 'approved', awarded_points = $2, level_id = $3, role_id = $4, comment = $5 where id = $1`, [id, points, levelId, roleId, data.comment ?? ''])
      await audit(db, current.id, 'Заявка одобрена', claim.title)
    } else {
      const status = data.action === 'return' ? 'returned' : 'rejected'
      await db.query(`update claims set status = $2, comment = $3 where id = $1`, [id, status, data.comment])
      await notify(db, Number(claim.user_id), `Заявка «${claim.title}»: ${data.comment}`)
      await audit(db, current.id, data.action === 'return' ? 'Заявка возвращена' : 'Заявка отклонена', claim.title)
    }
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/staff/events') {
    const current = staff(user)
    return (
      await db.query(
        `select e.*, d.short, d.color, l.name as level,
                (select count(*) from event_participants p where p.event_id = e.id and p.signup = 'registered')::int as taken
         from events e join directions d on d.id = e.direction_id
         join levels l on l.id = e.level_id
         where $1 or e.direction_id = any($2::bigint[]) order by e.starts_at desc`,
        [isAdmin(current), current.directions],
      )
    ).rows
  }

  if (method === 'POST' && route === '/api/staff/events') {
    const current = staff(user)
    const data = body as Record<string, string>
    if (!ownsDirection(current, Number(data.directionId))) throw new HttpError(403, 'Чужое направление')
    const row = await db.query<{ id: number }>(
      `insert into events (direction_id, type_id, level_id, title, description, starts_at, place, seats, signup_until, status, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'open', $10) returning id`,
      [data.directionId, data.typeId || null, data.levelId, data.title, data.description ?? '', data.startsAt, data.place ?? '', data.seats || null, data.signupUntil || null, current.id],
    )
    await audit(db, current.id, 'Создано мероприятие', data.title)
    return { id: Number(row.rows[0].id) }
  }

  const people = match(route, '/api/staff/events/:id/people')
  if (method === 'GET' && people) {
    const current = staff(user)
    const id = Number(people.id)
    const event = (await db.query<{ direction_id: number }>(`select direction_id from events where id = $1`, [id])).rows[0]
    if (!event || !ownsDirection(current, Number(event.direction_id))) throw new HttpError(403, 'Чужое направление')
    return (
      await db.query(
        `select p.*, pr.last_name, pr.first_name, g.code as group_code
         from event_participants p
         join student_profiles pr on pr.user_id = p.user_id
         left join groups g on g.id = pr.group_id
         where p.event_id = $1 and p.signup = 'registered'
         order by pr.last_name`,
        [id],
      )
    ).rows
  }

  const mark = match(route, '/api/staff/events/:id/mark')
  if (method === 'POST' && mark) {
    const current = staff(user)
    const id = Number(mark.id)
    const data = body as { userId: number; attended: boolean; roleId?: number }
    const event = (await db.query<{ direction_id: number }>(`select direction_id from events where id = $1`, [id])).rows[0]
    if (!ownsDirection(current, Number(event.direction_id))) throw new HttpError(403, 'Чужое направление')
    if (data.userId === current.id) throw new Error('Нельзя отмечать себя')
    await db.query(
      `insert into event_participants (event_id, user_id, signup, attended, role_id) values ($1, $2, 'registered', $3, $4)
       on conflict (event_id, user_id) do update set attended = $3, role_id = $4, signup = 'registered'`,
      [id, data.userId, data.attended, data.attended ? data.roleId : null],
    )
    await db.query(`update events set status = 'marking' where id = $1 and status = 'open'`, [id])
    return { ok: true }
  }

  const creditEvent = match(route, '/api/staff/events/:id/credit')
  if (method === 'POST' && creditEvent) {
    const current = staff(user)
    const id = Number(creditEvent.id)
    const event = (await db.query<{ direction_id: number; level_id: number; title: string; starts_at: string }>(`select * from events where id = $1`, [id])).rows[0]
    if (!ownsDirection(current, Number(event.direction_id))) throw new HttpError(403, 'Чужое направление')
    const attendees = await db.query<{ user_id: number; role_id: number }>(`select user_id, role_id from event_participants where event_id = $1 and attended = true and credited = false`, [id])
    const semester = await semesterForDate(db, dayOf(event.starts_at))
    let count = 0
    for (const person of attendees.rows) {
      if (Number(person.user_id) === current.id) continue
      const points = await scalePoints(db, Number(event.level_id), Number(person.role_id))
      await credit(db, {
        studentId: Number(person.user_id),
        points,
        semesterId: Number(semester.id),
        directionId: Number(event.direction_id),
        title: event.title,
        source: `event:${id}`,
        actorId: current.id,
      })
      await db.query(`update event_participants set credited = true where event_id = $1 and user_id = $2`, [id, person.user_id])
      count += 1
    }
    await db.query(`update events set status = 'done' where id = $1`, [id])
    await audit(db, current.id, 'Начислены баллы за мероприятие', `${event.title}: ${count}`)
    return { count }
  }

  if (method === 'GET' && route === '/api/staff/tasks') {
    const current = staff(user)
    return (
      await db.query(
        `select t.*, d.short, a.user_id, a.status, a.proof, p.last_name, p.first_name
         from tasks t join directions d on d.id = t.direction_id
         left join task_assignees a on a.task_id = t.id
         left join student_profiles p on p.user_id = a.user_id
         where $1 or t.direction_id = any($2::bigint[])
         order by t.id desc`,
        [isAdmin(current), current.directions],
      )
    ).rows
  }

  if (method === 'POST' && route === '/api/staff/tasks') {
    const current = staff(user)
    const data = body as { directionId: number; title: string; points: number; dueOn?: string; open?: boolean; assigneeIds?: number[] }
    if (!ownsDirection(current, Number(data.directionId))) throw new HttpError(403, 'Чужое направление')
    if (data.points < 1 || data.points > 10) throw new Error('Поручение стоит от 1 до 10 баллов')
    const row = await db.query<{ id: number }>(
      `insert into tasks (direction_id, title, points, due_on, open_signup, created_by) values ($1, $2, $3, $4, $5, $6) returning id`,
      [data.directionId, data.title, data.points, data.dueOn || null, Boolean(data.open), current.id],
    )
    for (const assignee of data.assigneeIds ?? []) {
      if (assignee === current.id) throw new Error('Нельзя назначить поручение себе')
      await db.query(`insert into task_assignees (task_id, user_id, status) values ($1, $2, 'assigned')`, [row.rows[0].id, assignee])
      await notify(db, assignee, `Новое поручение: ${data.title}`)
    }
    return { id: Number(row.rows[0].id) }
  }

  const taskReview = match(route, '/api/staff/tasks/:id/review')
  if (method === 'POST' && taskReview) {
    const current = staff(user)
    const id = Number(taskReview.id)
    const data = body as { userId: number; approve: boolean; comment?: string }
    const task = (await db.query<{ direction_id: number; title: string; points: number }>(`select * from tasks where id = $1`, [id])).rows[0]
    if (!ownsDirection(current, Number(task.direction_id))) throw new HttpError(403, 'Чужое направление')
    if (data.userId === current.id) throw new Error('Нельзя проверять своё поручение')
    if (data.approve) {
      const semester = await activeSemester(db)
      await credit(db, {
        studentId: data.userId,
        points: Number(task.points),
        semesterId: Number(semester.id),
        directionId: Number(task.direction_id),
        title: task.title,
        source: `task:${id}:${data.userId}`,
        actorId: current.id,
      })
      await db.query(`update task_assignees set status = 'done' where task_id = $1 and user_id = $2`, [id, data.userId])
    } else {
      if (!data.comment?.trim()) throw new Error('Нужен комментарий')
      await db.query(`update task_assignees set status = 'returned', comment = $3 where task_id = $1 and user_id = $2`, [id, data.userId, data.comment])
      await notify(db, data.userId, `Поручение вернули: ${data.comment}`)
    }
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/staff/students') {
    const current = staff(user)
    const q = query.q ?? ''
    const scopeAll = isAdmin(current) || query.scope === 'all'
    const rows = await db.query<{ id: number; last_name: string }>(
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
      [q, scopeAll, current.directions],
    )
    const semester = await activeSemester(db)
    const ranked = semester ? await ratingRows(db, Number(semester.id), null, null, null) : []
    const byId = new Map(ranked.map((row) => [row.id, row]))
    const out: ({ id: number; last_name: string; rating: number; wallet: number; place: number | null; activities: number; directions: string } & Record<string, unknown>)[] = []
    for (const row of rows.rows) {
      const money = semester ? await balances(db, Number(row.id), Number(semester.id)) : { rating: 0, wallet: 0 }
      const place = byId.get(Number(row.id))
      out.push({ ...row, rating: money.rating, wallet: money.wallet, place: place?.place ?? null, activities: place?.activities ?? 0, directions: place?.directions ?? '' })
    }
    out.sort((a, b) => b.rating - a.rating || a.last_name.localeCompare(b.last_name, 'ru'))
    return out
  }

  const studentCard = match(route, '/api/staff/students/:id')
  if (method === 'GET' && studentCard) {
    staff(user)
    const id = Number(studentCard.id)
    const profile = await db.query(`select u.email, u.status, p.*, g.code as group_code from users u join student_profiles p on p.user_id = u.id left join groups g on g.id = p.group_id where u.id = $1`, [id])
    const semester = await activeSemester(db)
    const money = await balances(db, id, Number(semester.id))
    const ledger = await db.query(`select * from ledger_entries where student_id = $1 order by id desc`, [id])
    return { profile: profile.rows[0], ...money, ledger: ledger.rows }
  }

  if (method === 'GET' && route === '/api/staff/ledger') {
    const current = staff(user)
    const scopeAll = isAdmin(current) || query.scope === 'all'
    return (
      await db.query(
        `select l.*, p.last_name, p.first_name, g.code as group_code, d.short
         from ledger_entries l
         join student_profiles p on p.user_id = l.student_id
         left join groups g on g.id = p.group_id
         left join directions d on d.id = l.direction_id
         where $1 or l.direction_id = any($2::bigint[])
         order by l.id desc limit 200`,
        [scopeAll, current.directions],
      )
    ).rows
  }

  const ledgerReverse = match(route, '/api/staff/ledger/:id/reverse')
  if (method === 'POST' && ledgerReverse) {
    const current = staff(user)
    const id = Number(ledgerReverse.id)
    const reason = String((body as { reason?: string }).reason ?? '')
    const entry = (await db.query<{ direction_id: number | null }>(`select direction_id from ledger_entries where id = $1`, [id])).rows[0]
    if (!entry) throw new Error('Запись не найдена')
    if (!isAdmin(current) && (entry.direction_id == null || !current.directions.includes(Number(entry.direction_id)))) throw new HttpError(403, 'Чужое направление')
    await reverse(db, { entryId: id, reason, actorId: current.id })
    await audit(db, current.id, 'Отмена начисления', reason)
    return { ok: true }
  }

  if (method === 'POST' && route === '/api/staff/special') {
    const current = admin(user)
    const data = body as { studentId: number; points: number; directionId?: number; title: string; reason: string }
    const semester = await activeSemester(db)
    if (!semester) throw new Error('Семестр закрыт')
    const id = await credit(db, {
      studentId: Number(data.studentId),
      points: Number(data.points),
      semesterId: Number(semester.id),
      directionId: data.directionId ? Number(data.directionId) : null,
      title: data.title,
      source: `special:${Date.now()}:${data.studentId}`,
      actorId: current.id,
      kind: 'special',
      reason: data.reason,
    })
    await audit(db, current.id, 'Особое начисление', data.reason)
    return { id }
  }

  if (method === 'GET' && route === '/api/staff/results') {
    staff(user)
    const semester = await activeSemester(db)
    const overall = await ratingRows(db, Number(semester.id), null, null, null)
    const directions = await db.query<{ id: number; short: string }>(`select id, short from directions where college_wide = false order by id`)
    const byDirection = []
    for (const direction of directions.rows) {
      const rows = await ratingRows(db, Number(semester.id), null, Number(direction.id), null)
      byDirection.push({ direction: direction.short, rows: rows.slice(0, 3) })
    }
    return { semester, overall: overall.slice(0, 10), byDirection }
  }

  if (method === 'GET' && route === '/api/staff/results.xlsx') {
    staff(user)
    const semester = await activeSemester(db)
    const rows = await ratingRows(db, Number(semester.id), null, null, null)
    const lines = ['Место;Фамилия;Имя;Группа;Баллы;Активностей', ...rows.map((row) => [row.place, row.last_name, row.first_name, row.group_code, row.points, row.activities].join(';'))]
    return new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  }

  if (method === 'POST' && route === '/api/staff/semesters/close') {
    const current = admin(user)
    const semester = await activeSemester(db)
    if (!semester || semester.status === 'closed') throw new Error('Семестр уже закрыт')
    const rows = await ratingRows(db, Number(semester.id), null, null, null)
    for (const row of rows) {
      await db.query(`insert into semester_results (semester_id, user_id, place, points) values ($1, $2, $3, $4) on conflict do nothing`, [semester.id, row.id, row.place, row.points])
    }
    await db.query(`update semesters set status = 'closed' where id = $1`, [semester.id])
    await audit(db, current.id, 'Семестр закрыт', semester.title)
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/staff/orders') {
    admin(user)
    return (
      await db.query(
        `select o.*, i.name, p.last_name, p.first_name, g.code as group_code
         from orders o join shop_items i on i.id = o.item_id
         join student_profiles p on p.user_id = o.student_id
         left join groups g on g.id = p.group_id
         order by o.id desc`,
      )
    ).rows
  }

  const orderStatus = match(route, '/api/staff/orders/:id')
  if (method === 'POST' && orderStatus) {
    const current = admin(user)
    const id = Number(orderStatus.id)
    const status = String((body as { status: string }).status)
    if (!['ready', 'issued', 'cancelled'].includes(status)) throw new Error('Неизвестный статус')
    if (status === 'cancelled') await cancelOrder(db, { orderId: id, actorId: current.id, studentOnly: false })
    else {
      const order = (await db.query<{ student_id: number; name: string }>(`select o.student_id, i.name from orders o join shop_items i on i.id = o.item_id where o.id = $1`, [id])).rows[0]
      await db.query(`update orders set status = $2 where id = $1`, [id, status])
      if (status === 'ready') await notify(db, Number(order.student_id), `Заказ «${order.name}» готов к выдаче`)
    }
    await audit(db, current.id, 'Статус заказа', `${id} ${status}`)
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/staff/shop') {
    admin(user)
    return (await db.query(`select * from shop_items order by price`)).rows
  }

  if (method === 'POST' && route === '/api/staff/shop') {
    const current = admin(user)
    const data = body as Record<string, string | number | boolean | null>
    if (data.id) {
      await db.query(`update shop_items set name = $2, price = $3, stock = $4, active = $5, limit_count = $6 where id = $1`, [data.id, data.name, data.price, data.stock, data.active, data.limitCount])
    } else {
      await db.query(`insert into shop_items (name, price, stock, limit_count, limit_period, active) values ($1, $2, $3, $4, 'semester', true)`, [data.name, data.price, data.stock, data.limitCount ?? null])
    }
    await audit(db, current.id, 'Магазин изменён', String(data.name))
    return { ok: true }
  }

  if (method === 'GET' && route === '/api/staff/semesters') {
    staff(user)
    return (await db.query(`select * from semesters order by starts_on desc`)).rows
  }

  if (method === 'GET' && route === '/api/staff/audit') {
    admin(user)
    return (await db.query(`select a.*, u.email from audit_log a join users u on u.id = a.actor_id order by a.id desc limit 200`)).rows
  }

  if (method === 'GET' && route === '/api/staff/people') {
    admin(user)
    return (await db.query(`select u.id, u.email, array_agg(r.role) as roles from users u join user_roles r on r.user_id = u.id where r.role in ('admin', 'moderator') group by u.id order by u.email`)).rows
  }

  if (method === 'POST' && route === '/api/staff/scale') {
    const current = admin(user)
    const data = body as { levelId: number; roleId: number; points: number }
    await db.query(`update point_rules set points = $3 where level_id = $1 and role_id = $2`, [data.levelId, data.roleId, data.points])
    await audit(db, current.id, 'Шкала изменена', `${data.levelId}/${data.roleId} → ${data.points}`)
    return { ok: true }
  }

  throw new HttpError(404, 'Не найдено')
}

export function localError(error: unknown) {
  if (error instanceof HttpError) return error
  const message = error instanceof Error ? error.message : 'Не получилось выполнить запрос'
  if (/duplicate key|violates|Failed to|PGlite|indexedDB/i.test(message)) {
    return new HttpError(400, 'Не получилось открыть демо. Обновите страницу.')
  }
  return new HttpError(400, message)
}
