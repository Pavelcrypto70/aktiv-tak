import type { Db } from './db.js'

export type CreditInput = {
  studentId: number
  points: number
  semesterId: number
  directionId: number | null
  title: string
  source: string
  actorId: number
  kind?: 'earn' | 'special'
  reason?: string
}

export async function balances(db: Db, studentId: number, semesterId: number) {
  const rating = await db.query<{ n: number }>(
    `select coalesce(sum(rating_delta), 0)::int as n from ledger_entries where student_id = $1 and semester_id = $2`,
    [studentId, semesterId],
  )
  const wallet = await db.query<{ n: number }>(
    `select coalesce(sum(wallet_delta), 0)::int as n from ledger_entries where student_id = $1`,
    [studentId],
  )
  return { rating: Number(rating.rows[0].n), wallet: Number(wallet.rows[0].n) }
}

export async function yearRating(db: Db, studentId: number, yearLabel: string) {
  const row = await db.query<{ n: number }>(
    `select coalesce(sum(l.rating_delta), 0)::int as n
     from ledger_entries l join semesters s on s.id = l.semester_id
     where l.student_id = $1 and s.year_label = $2`,
    [studentId, yearLabel],
  )
  return Number(row.rows[0].n)
}

export async function credit(db: Db, input: CreditInput) {
  if (input.studentId === input.actorId) throw new Error('Нельзя начислить баллы себе')
  if (input.points <= 0) throw new Error('Баллы должны быть больше нуля')
  if (input.kind === 'special' && !input.reason?.trim()) throw new Error('Для особого начисления нужна причина')

  return db.tx(async (tx) => {
    const semester = await tx.query<{ status: string }>(`select status from semesters where id = $1`, [input.semesterId])
    if (!semester.rows[0] || semester.rows[0].status === 'closed') throw new Error('Семестр закрыт')

    const dup = await tx.query(
      `select id from ledger_entries
       where student_id = $1 and source = $2 and kind in ('earn', 'special') and reverses_id is null
         and not exists (select 1 from ledger_entries r where r.reverses_id = ledger_entries.id)`,
      [input.studentId, input.source],
    )
    if (dup.rows[0]) throw new Error('За эту активность уже начислено')

    const inserted = await tx.query<{ id: number }>(
      `insert into ledger_entries
        (student_id, kind, rating_delta, wallet_delta, semester_id, direction_id, title, source, actor_id, reason)
       values ($1, $2, $3, $3, $4, $5, $6, $7, $8, $9)
       returning id`,
      [
        input.studentId,
        input.kind ?? 'earn',
        input.points,
        input.semesterId,
        input.directionId,
        input.title,
        input.source,
        input.actorId,
        input.reason ?? '',
      ],
    )
    await tx.query(`insert into notifications (user_id, text) values ($1, $2)`, [
      input.studentId,
      `+${input.points} баллов: ${input.title}`,
    ])
    return Number(inserted.rows[0].id)
  })
}

export async function reverse(db: Db, input: { entryId: number; reason: string; actorId: number }) {
  if (!input.reason.trim()) throw new Error('Нужна причина отмены')
  return db.tx(async (tx) => {
    const found = await tx.query<{
      id: number
      student_id: number
      kind: string
      rating_delta: number
      wallet_delta: number
      semester_id: number
      direction_id: number | null
      title: string
      source: string
      status: string
    }>(
      `select l.*, s.status from ledger_entries l join semesters s on s.id = l.semester_id where l.id = $1`,
      [input.entryId],
    )
    const entry = found.rows[0]
    if (!entry) throw new Error('Начисление не найдено')
    if (entry.status === 'closed') throw new Error('Семестр закрыт')
    if (entry.kind === 'reversal' || entry.kind === 'purchase') throw new Error('Эту запись нельзя отменить так')
    const already = await tx.query(`select id from ledger_entries where reverses_id = $1`, [entry.id])
    if (already.rows[0]) throw new Error('Начисление уже отменено')

    await tx.query(
      `insert into ledger_entries
        (student_id, kind, rating_delta, wallet_delta, semester_id, direction_id, title, source, actor_id, reason, reverses_id)
       values ($1, 'reversal', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        entry.student_id,
        -entry.rating_delta,
        -entry.wallet_delta,
        entry.semester_id,
        entry.direction_id,
        entry.title,
        entry.source,
        input.actorId,
        input.reason.trim(),
        entry.id,
      ],
    )
    await tx.query(`insert into notifications (user_id, text) values ($1, $2)`, [
      entry.student_id,
      `Отменено начисление «${entry.title}»: ${input.reason.trim()}`,
    ])
  })
}

export async function purchase(db: Db, input: { studentId: number; itemId: number; semesterId: number; size?: string }) {
  return db.tx(async (tx) => {
    const item = (
      await tx.query<{
        id: number
        name: string
        price: number
        stock: number | null
        limit_count: number | null
        limit_period: string | null
        active: boolean
        needs_size: boolean
      }>(`select * from shop_items where id = $1 for update`, [input.itemId])
    ).rows[0]
    if (!item || !item.active) throw new Error('Товар недоступен')
    if (item.needs_size && !input.size) throw new Error('Выберите размер')
    if (item.stock !== null && item.stock <= 0) throw new Error('Нет в наличии')

    const wallet = await balances(tx, input.studentId, input.semesterId)
    if (wallet.wallet < item.price) throw new Error(wallet.wallet < 0 ? 'Кошелёк отрицательный, покупки закрыты' : 'Не хватает баллов в кошельке')

    if (item.limit_count) {
      const periodSql =
        item.limit_period === 'year'
          ? `and o.created_at >= date_trunc('year', now())`
          : `and o.created_at >= (select starts_on from semesters where id = $3)`
      const used = await tx.query<{ n: number }>(
        `select count(*)::int as n from orders o
         where o.student_id = $1 and o.item_id = $2 and o.status <> 'cancelled' ${item.limit_period === 'year' ? '' : periodSql}`,
        item.limit_period === 'year' ? [input.studentId, input.itemId] : [input.studentId, input.itemId, input.semesterId],
      )
      if (Number(used.rows[0].n) >= item.limit_count) throw new Error('Лимит на этот товар уже исчерпан')
    }

    if (item.stock !== null) {
      await tx.query(`update shop_items set stock = stock - 1 where id = $1`, [item.id])
    }
    const order = await tx.query<{ id: number }>(
      `insert into orders (student_id, item_id, price, size, status) values ($1, $2, $3, $4, 'placed') returning id`,
      [input.studentId, item.id, item.price, input.size ?? ''],
    )
    await tx.query(
      `insert into ledger_entries
        (student_id, kind, rating_delta, wallet_delta, semester_id, direction_id, title, source, actor_id)
       values ($1, 'purchase', 0, $2, $3, null, $4, $5, $1)`,
      [input.studentId, -item.price, input.semesterId, item.name, `order:${order.rows[0].id}`],
    )
    return Number(order.rows[0].id)
  })
}

export async function cancelOrder(db: Db, input: { orderId: number; actorId: number; studentOnly: boolean }) {
  return db.tx(async (tx) => {
    const order = (
      await tx.query<{ id: number; student_id: number; item_id: number; price: number; status: string; name: string }>(
        `select o.*, i.name from orders o join shop_items i on i.id = o.item_id where o.id = $1 for update`,
        [input.orderId],
      )
    ).rows[0]
    if (!order) throw new Error('Заказ не найден')
    if (input.studentOnly && order.student_id !== input.actorId) throw new Error('Чужой заказ')
    if (order.status === 'cancelled' || order.status === 'issued') throw new Error('Заказ уже нельзя отменить')
    if (input.studentOnly && order.status !== 'placed') throw new Error('Отменить можно, пока заказ не собран')

    await tx.query(`update orders set status = 'cancelled' where id = $1`, [order.id])
    await tx.query(`update shop_items set stock = stock + 1 where id = $1 and stock is not null`, [order.item_id])
    const semester = await tx.query<{ id: number }>(`select id from semesters where status = 'active' limit 1`)
    await tx.query(
      `insert into ledger_entries
        (student_id, kind, rating_delta, wallet_delta, semester_id, title, source, actor_id, reason)
       values ($1, 'refund', 0, $2, $3, $4, $5, $6, 'Отмена заказа')`,
      [order.student_id, order.price, semester.rows[0].id, order.name, `order:${order.id}`, input.actorId],
    )
  })
}

export async function scalePoints(db: Db, levelId: number, roleId: number) {
  const row = await db.query<{ points: number }>(`select points from point_rules where level_id = $1 and role_id = $2`, [levelId, roleId])
  if (!row.rows[0]) throw new Error('Нет правила шкалы')
  return Number(row.rows[0].points)
}
