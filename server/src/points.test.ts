import { beforeEach, describe, expect, it } from 'vitest'
import { openDb, type Db } from './db.js'
import { migrate } from './schema.js'
import { balances, credit, purchase, reverse } from './points.js'

let db: Db

beforeEach(async () => {
  db = await openDb('memory')
  await migrate(db)
  await db.query(`insert into users (id, email, password_hash, status) values (1, 'a@tak', 'x', 'active'), (2, 'm@tak', 'x', 'active')`)
  await db.query(`insert into semesters (id, title, starts_on, ends_on, year_label, status, late_days) values (1, 'Осень', '2026-09-01', '2026-12-31', '2026/27', 'active', 14)`)
  await db.query(`insert into directions (id, name, short, mark, color) values (1, 'ТАКт', 'ТАКт', 'Т', '#8b4fc4')`)
  await db.query(`insert into shop_items (id, name, price, stock, limit_count, limit_period, active) values (1, 'Блокнот', 30, 5, 1, 'semester', true)`)
})

describe('журнал баллов', () => {
  it('начисление увеличивает рейтинг и кошелёк', async () => {
    await credit(db, { studentId: 1, points: 10, semesterId: 1, directionId: 1, title: 'Концерт', source: 'event:1', actorId: 2 })
    expect(await balances(db, 1, 1)).toEqual({ rating: 10, wallet: 10 })
  })

  it('покупка уменьшает только кошелёк', async () => {
    await credit(db, { studentId: 1, points: 40, semesterId: 1, directionId: 1, title: 'Концерт', source: 'event:1', actorId: 2 })
    await purchase(db, { studentId: 1, itemId: 1, semesterId: 1 })
    expect(await balances(db, 1, 1)).toEqual({ rating: 40, wallet: 10 })
  })

  it('повторное начисление за тот же источник отклоняется', async () => {
    await credit(db, { studentId: 1, points: 10, semesterId: 1, directionId: 1, title: 'Концерт', source: 'event:1', actorId: 2 })
    await expect(
      credit(db, { studentId: 1, points: 10, semesterId: 1, directionId: 1, title: 'Концерт', source: 'event:1', actorId: 2 }),
    ).rejects.toThrow(/уже начислено/)
  })

  it('модератор не может начислить баллы себе', async () => {
    await expect(
      credit(db, { studentId: 2, points: 10, semesterId: 1, directionId: 1, title: 'Концерт', source: 'event:2', actorId: 2 }),
    ).rejects.toThrow(/себе/)
  })

  it('отмена после покупки уводит кошелёк в минус и закрывает новые покупки', async () => {
    const id = await credit(db, { studentId: 1, points: 30, semesterId: 1, directionId: 1, title: 'Концерт', source: 'event:1', actorId: 2 })
    await purchase(db, { studentId: 1, itemId: 1, semesterId: 1 })
    await reverse(db, { entryId: id, reason: 'Ошибка', actorId: 2 })
    expect(await balances(db, 1, 1)).toEqual({ rating: 0, wallet: -30 })
    await expect(purchase(db, { studentId: 1, itemId: 1, semesterId: 1 })).rejects.toThrow(/Кошел/)
  })

  it('закрытый семестр не принимает отмену', async () => {
    const id = await credit(db, { studentId: 1, points: 10, semesterId: 1, directionId: 1, title: 'Концерт', source: 'event:1', actorId: 2 })
    await db.query(`update semesters set status = 'closed' where id = 1`)
    await expect(reverse(db, { entryId: id, reason: 'Ошибка', actorId: 2 })).rejects.toThrow(/закрыт/)
  })
})
