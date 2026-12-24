import { beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from './app.js'
import { openDb } from './db.js'
import { seed } from './seed.js'

const db = await openDb('memory')
await seed(db)
const app = await buildApp(db)

async function login(email: string, password: string) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })
  const cookie = res.cookies.find((c) => c.name === 'session')
  return cookie ? `session=${cookie.value}` : ''
}

describe('доступ', () => {
  let pending = ''
  let student = ''
  let moderator = ''

  beforeAll(async () => {
    pending = await login('liza@tak.local', 'Tak-student-2026')
    student = await login('anna@tak.local', 'Tak-student-2026')
    moderator = await login('laptev@tak.local', 'Tak-curator-2026')
  })

  it('неверифицированный студент не видит мероприятия', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/events', headers: { cookie: pending } })
    expect(res.statusCode).toBe(403)
  })

  it('студент видит рейтинг без полных фамилий', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/rating', headers: { cookie: student } })
    expect(res.statusCode).toBe(200)
    const rows = res.json() as { name: string }[]
    expect(rows[0].name).toMatch(/^[А-ЯЁ][а-яё]+ [А-ЯЁ]\.$/)
  })

  it('модератор не видит заявки чужого направления', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/staff/claims', headers: { cookie: moderator } })
    const rows = res.json() as { short: string }[]
    expect(rows.every((row) => row.short === 'media.ТАК')).toBe(true)
  })
})
