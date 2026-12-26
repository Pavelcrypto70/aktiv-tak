import { hashPassword } from './auth'
import type { Db } from './db'
import { credit, purchase, reverse } from './points'
import { migrate } from './schema'

const directions = [
  ['Творческий центр «ТАКт»', 'ТАКт', 'Т', '#8b4fc4'],
  ['Медиацентр «media.ТАК»', 'media.ТАК', 'М', '#2f74e0'],
  ['Учебный центр «СтарТАК»', 'СтарТАК', 'С', '#2f9e44'],
  ['Совет общежития', 'Совет общежития', 'СО', '#0c9488'],
  ['Движение первых', 'Движение первых', 'ДП', '#d6336c'],
  ['Наставничество «ШНитТ»', 'ШНитТ', 'Ш', '#5563c9'],
  ['Военно-патриотический отряд «Крепость»', 'Крепость', 'К', '#5a7330'],
  ['Волонтёрская организация «Просто ТАК»', 'Просто ТАК', 'ПТ', '#c92a2a'],
  ['Отряд волонтёров-ветеранов', 'Волонтёры-ветераны', 'ВВ', '#8a6a52'],
  ['Клуб фланкировки', 'Фланкировка', 'Ф', '#1c7891'],
  ['Клуб КВН', 'КВН', 'КВН', '#e8590c'],
] as const

const scale = [
  [5, 8, 10, 10],
  [10, 15, 20, 15],
  [20, 30, 40, 30],
  [30, 45, 60, 45],
  [40, 60, 80, 60],
  [50, 75, 100, 75],
]

const hashes = new Map<string, string>()

async function user(db: Db, email: string, password: string, status: string, roles: string[], confirmed = true) {
  if (!hashes.has(password)) hashes.set(password, await hashPassword(password))
  const row = await db.query<{ id: number }>(
    `insert into users (email, password_hash, status, email_confirmed) values ($1, $2, $3, $4) returning id`,
    [email, hashes.get(password), status, confirmed],
  )
  const id = Number(row.rows[0].id)
  for (const role of roles) await db.query(`insert into user_roles (user_id, role) values ($1, $2)`, [id, role])
  return id
}

async function profile(
  db: Db,
  userId: number,
  last: string,
  first: string,
  middle: string,
  birth: string,
  groupId: number,
  phone = '',
) {
  await db.query(
    `insert into student_profiles (user_id, last_name, first_name, middle_name, birth_date, phone, group_id, consent, parent_consent)
     values ($1, $2, $3, $4, $5, $6, $7, true, true)`,
    [userId, last, first, middle, birth, phone, groupId],
  )
}

const demoEmails = ['admin@tak.local', 'laptev@tak.local', 'anna@tak.local', 'liza@tak.local']
const DEMO_REV = '2'
const DEMO_REV_KEY = 'aktiv-tak-demo-rev'

let seeding: Promise<void> | null = null

async function demoReady(db: Db) {
  const rows = await db.query<{ n: number }>(
    `select count(*)::int as n from users
     where email in ('admin@tak.local', 'laptev@tak.local', 'anna@tak.local', 'liza@tak.local')`,
  )
  return Number(rows.rows[0]?.n) === demoEmails.length
}

async function rebuildDemo(db: Db, force = false) {
  await db.tx(async (tx) => {
    if (!force && (await demoReady(tx))) return
    await tx.exec('drop schema if exists public cascade')
    await tx.exec('create schema public')
    await migrate(tx)
    await fillDemo(tx)
  })
}

export async function seed(db: Db) {
  if (!seeding) {
    seeding = (async () => {
      await migrate(db)
      const stale = localStorage.getItem(DEMO_REV_KEY) !== DEMO_REV
      if (!stale && (await demoReady(db))) return
      await rebuildDemo(db, stale)
      localStorage.setItem(DEMO_REV_KEY, DEMO_REV)
    })().finally(() => {
      seeding = null
    })
  }
  await seeding
}

async function fillDemo(db: Db) {
  const groups = [
    ['ВТ-24', 'Ветеринария', 2],
    ['АГ-23', 'Агрономия', 3],
    ['МХ-23', 'Механизация', 3],
    ['ИС-24', 'Информационные системы', 2],
    ['АГ-26', 'Агрономия', 1],
    ['ЭК-25', 'Экономика', 1],
    ['МХ-24', 'Механизация', 2],
    ['ВТ-23', 'Ветеринария', 3],
    ['ЗУ-24', 'Землеустройство', 2],
    ['ПК-24', 'Переработка', 2],
    ['АГ-24', 'Агрономия', 2],
    ['МХ-25', 'Механизация', 1],
  ] as const
  const groupIds: Record<string, number> = {}
  for (const [code, specialty, course] of groups) {
    const row = await db.query<{ id: number }>(
      `insert into groups (code, specialty, course) values ($1, $2, $3) returning id`,
      [code, specialty, course],
    )
    groupIds[code] = Number(row.rows[0].id)
  }
  await db.query(`insert into group_roster (group_id, full_name) values ($1, 'Соколова Анна Игоревна'), ($2, 'Воронцова Елизавета Андреевна')`, [
    groupIds['ВТ-24'],
    groupIds['АГ-26'],
  ])

  const dirIds: number[] = []
  for (const [name, short, mark, color] of directions) {
    const row = await db.query<{ id: number }>(
      `insert into directions (name, short, mark, color) values ($1, $2, $3, $4) returning id`,
      [name, short, mark, color],
    )
    dirIds.push(Number(row.rows[0].id))
  }
  const college = await db.query<{ id: number }>(
    `insert into directions (name, short, mark, color, college_wide) values ('Общеколледжные', 'Общеколледжные', 'ТАК', '#5e7a6b', true) returning id`,
  )
  const collegeId = Number(college.rows[0].id)

  const levelNames = ['Колледж', 'Город / район', 'Область', 'Округ (СФО)', 'Россия', 'Международный']
  const roleNames = ['Участник', 'Призёр', 'Победитель', 'Организатор']
  const levelIds: number[] = []
  const roleIds: number[] = []
  for (const [i, name] of levelNames.entries()) {
    const row = await db.query<{ id: number }>(`insert into levels (name, sort) values ($1, $2) returning id`, [name, i])
    levelIds.push(Number(row.rows[0].id))
  }
  for (const [i, name] of roleNames.entries()) {
    const row = await db.query<{ id: number }>(`insert into roles (name, sort) values ($1, $2) returning id`, [name, i])
    roleIds.push(Number(row.rows[0].id))
  }
  for (let i = 0; i < levelIds.length; i++) {
    for (let j = 0; j < roleIds.length; j++) {
      await db.query(`insert into point_rules (level_id, role_id, points) values ($1, $2, $3)`, [levelIds[i], roleIds[j], scale[i][j]])
    }
  }
  for (const name of ['Конкурс', 'Фестиваль', 'Форум', 'Концерт', 'Акция', 'Соревнование', 'Медиаматериал', 'Поручение', 'Иное']) {
    await db.query(`insert into activity_types (name) values ($1)`, [name])
  }
  await db.query(`insert into special_rules (direction_id, name, points) values ($1, 'Опубликованный материал', 3), ($2, 'Сопровождение подопечного в течение семестра', 15)`, [
    dirIds[1],
    dirIds[5],
  ])

  await db.query(
    `insert into semesters (title, starts_on, ends_on, year_label, status, late_days)
     values ('Осенний семестр 2026/27', '2026-09-01', '2026-12-31', '2026/27', 'active', 14),
            ('Весенний семестр 2025/26', '2026-01-12', '2026-06-30', '2025/26', 'closed', 14)`,
  )
  const semester = await db.query<{ id: number }>(`select id from semesters where status = 'active'`)
  const semesterId = Number(semester.rows[0].id)

  const admin = await user(db, 'admin@tak.local', 'Tak-admin-2026', 'active', ['admin'])
  const laptev = await user(db, 'laptev@tak.local', 'Tak-curator-2026', 'active', ['moderator'])
  const tkachenko = await user(db, 'tkachenko@tak.local', 'Tak-curator-2026', 'active', ['moderator'])
  const kuzmina = await user(db, 'kuzmina@tak.local', 'Tak-curator-2026', 'active', ['moderator'])
  await profile(db, admin, 'Петрова', 'Екатерина', 'Андреевна', '1984-03-18', groupIds['ВТ-24'])
  await profile(db, laptev, 'Лаптев', 'Дмитрий', 'Олегович', '1991-07-02', groupIds['ИС-24'])
  await profile(db, tkachenko, 'Ткаченко', 'Мария', 'Андреевна', '1988-11-21', groupIds['АГ-23'])
  await profile(db, kuzmina, 'Кузьмина', 'Ирина', 'Васильевна', '1986-05-09', groupIds['ВТ-24'])
  await db.query(`insert into moderator_directions (user_id, direction_id) values ($1, $2), ($3, $4), ($5, $6)`, [
    laptev,
    dirIds[1],
    tkachenko,
    dirIds[7],
    kuzmina,
    dirIds[0],
  ])

  const anna = await user(db, 'anna@tak.local', 'Tak-student-2026', 'active', ['student'])
  await profile(db, anna, 'Соколова', 'Анна', 'Игоревна', '2007-04-12', groupIds['ВТ-24'], '+7 913 845-12-07')
  for (const d of [dirIds[0], dirIds[1], dirIds[7]]) {
    await db.query(`insert into direction_members (user_id, direction_id, status) values ($1, $2, 'confirmed')`, [anna, d])
  }
  await db.query(`insert into direction_members (user_id, direction_id, status) values ($1, $2, 'pending')`, [anna, dirIds[10]])

  const others = [
    ['melnikov', 'Мельников', 'Егор', 'МХ-23', '2006-02-01', 264, dirIds[6]],
    ['kovaleva', 'Ковалёва', 'Дарья', 'АГ-23', '2006-06-11', 231, dirIds[7]],
    ['zaitsev', 'Зайцев', 'Кирилл', 'ИС-24', '2007-01-20', 204, dirIds[1]],
    ['yakovleva', 'Яковлева', 'Полина', 'ЭК-25', '2007-09-03', 172, dirIds[0]],
    ['abdullaev', 'Абдуллаев', 'Тимур', 'МХ-24', '2007-03-14', 165, dirIds[6]],
    ['lebedeva', 'Лебедева', 'Вероника', 'ВТ-23', '2006-08-19', 158, dirIds[5]],
    ['frolov', 'Фролов', 'Максим', 'ЗУ-24', '2007-05-22', 151, dirIds[4]],
    ['guseva', 'Гусева', 'Алина', 'ПК-24', '2007-12-01', 143, dirIds[0]],
    ['smirnov', 'Смирнов', 'Никита', 'АГ-24', '2007-02-08', 139, dirIds[7]],
    ['karpova', 'Карпова', 'Софья', 'ВТ-24', '2007-07-30', 127, dirIds[1]],
    ['tarasov', 'Тарасов', 'Иван', 'МХ-25', '2008-01-16', 118, dirIds[9]],
    ['orlova', 'Орлова', 'Милана', 'АГ-23', '2006-10-04', 111, dirIds[2]],
    ['belov', 'Белов', 'Артём', 'МХ-23', '2006-04-27', 104, dirIds[3]],
    ['novikova', 'Новикова', 'Ева', 'ИС-24', '2007-06-18', 96, dirIds[10]],
    ['kuznetsov', 'Кузнецов', 'Павел', 'ЗУ-24', '2007-09-25', 88, dirIds[8]],
    ['morozova', 'Морозова', 'Дарина', 'ВТ-23', '2006-12-12', 74, dirIds[5]],
  ] as const
  const ids: Record<string, number> = { anna }
  for (const [key, last, first, group, birth, points, dir] of others) {
    const id = await user(db, `${key}@tak.local`, 'Tak-student-2026', 'active', ['student'])
    ids[key] = id
    await profile(db, id, last, first, '', birth, groupIds[group])
    await db.query(`insert into direction_members (user_id, direction_id, status) values ($1, $2, 'confirmed')`, [id, dir])
    const entry = await credit(db, {
      studentId: id,
      points,
      semesterId,
      directionId: dir,
      title: 'Итог активностей семестра',
      source: `seed:${id}`,
      actorId: admin,
    })
    await db.query(`update ledger_entries set created_at = $2 where id = $1`, [entry, `2026-12-${String(4 + (id % 12)).padStart(2, '0')}T11:00:00+07:00`])
  }

  const annaCredits = [
    [8, dirIds[0], 'Участие в концерте ко Дню учителя', 'seed:anna-teacher', kuzmina, '2026-10-04T12:00:00+07:00'],
    [5, dirIds[1], 'Фотоотчёт с линейки', 'seed:anna-photo', laptev, '2026-10-12T12:00:00+07:00'],
    [10, dirIds[7], 'Помощь на дне открытых дверей', 'seed:anna-doors', tkachenko, '2026-10-20T12:00:00+07:00'],
    [5, dirIds[0], 'Репетиция осеннего концерта', 'seed:anna-rehearsal', kuzmina, '2026-10-28T12:00:00+07:00'],
    [15, dirIds[7], 'Городской волонтёрский слёт', 'seed:anna-slet', tkachenko, '2026-11-06T12:00:00+07:00'],
    [8, dirIds[1], 'Пост о практике группы', 'seed:anna-post', laptev, '2026-11-12T12:00:00+07:00'],
    [10, dirIds[0], 'Ведущая концерта ко Дню матери', 'seed:anna-concert', kuzmina, '2026-11-22T12:00:00+07:00'],
    [5, dirIds[7], 'Сбор корма для приюта', 'seed:anna-feed', tkachenko, '2026-11-26T12:00:00+07:00'],
    [10, dirIds[7], 'Экологический субботник', 'seed:anna-clean', tkachenko, '2026-12-02T12:00:00+07:00'],
    [20, dirIds[1], 'Областной медиафорум', 'seed:anna-forum', laptev, '2026-12-03T12:00:00+07:00'],
    [10, dirIds[7], 'Донорская акция «Капля жизни»', 'seed:anna-donor', tkachenko, '2026-12-06T12:00:00+07:00'],
    [5, dirIds[0], 'Дежурство на репетиции', 'seed:anna-duty', kuzmina, '2026-12-08T12:00:00+07:00'],
    [25, dirIds[1], 'Съёмка открытого урока', 'seed:anna-lesson', laptev, '2026-12-09T12:00:00+07:00'],
    [20, dirIds[7], 'Городской форум волонтёров', 'seed:anna-city', tkachenko, '2026-11-18T12:00:00+07:00'],
    [16, dirIds[0], 'Оформление фойе к концерту', 'seed:anna-hall', kuzmina, '2026-11-30T12:00:00+07:00'],
    [4, dirIds[0], 'Поручение: афиша концерта', 'seed:anna-poster', kuzmina, '2026-12-15T12:00:00+07:00'],
    [20, dirIds[1], 'Репортаж с ярмарки «Сибирский урожай»', 'seed:anna-report', laptev, '2026-12-18T12:00:00+07:00'],
  ] as const
  let cleanId = 0
  for (const [points, dir, title, source, actor, at] of annaCredits) {
    const id = await credit(db, { studentId: anna, points, semesterId, directionId: dir, title, source, actorId: actor })
    await db.query(`update ledger_entries set created_at = $2 where id = $1`, [id, at])
    if (source === 'seed:anna-clean') cleanId = id
  }
  await reverse(db, { entryId: cleanId, reason: 'Баллы за субботник уже начислены по отметке участия', actorId: tkachenko })
  await db.query(`update ledger_entries set created_at = '2026-12-10T16:00:00+07:00' where reverses_id = $1`, [cleanId])

  const pending = await user(db, 'liza@tak.local', 'Tak-student-2026', 'pending', ['student'])
  await profile(db, pending, 'Воронцова', 'Елизавета', 'Андреевна', '2010-04-03', groupIds['АГ-26'])
  await db.query(`insert into direction_members (user_id, direction_id, status) values ($1, $2, 'pending')`, [pending, dirIds[7]])
  const pending2 = await user(db, 'ilya@tak.local', 'Tak-student-2026', 'pending', ['student'])
  await profile(db, pending2, 'Савельев', 'Илья', 'Петрович', '2008-02-11', groupIds['МХ-25'])
  await db.query(`insert into direction_members (user_id, direction_id, status) values ($1, $2, 'pending')`, [pending2, dirIds[9]])
  const pending3 = await user(db, 'nina@tak.local', 'Tak-student-2026', 'pending', ['student'])
  await profile(db, pending3, 'Крылова', 'Нина', 'Олеговна', '2007-08-08', groupIds['ПК-24'])
  await db.query(`insert into direction_members (user_id, direction_id, status) values ($1, $2, 'pending')`, [pending3, dirIds[0]])

  const types = await db.query<{ id: number; name: string }>(`select id, name from activity_types`)
  const typeId = (name: string) => Number(types.rows.find((t) => t.name === name)?.id)
  const events = [
    [dirIds[0], typeId('Концерт'), levelIds[0], 'Новогодний концерт «Зимний ТАКт»', '2026-12-24T15:00:00+07:00', 'Актовый зал, корпус 1', 30, kuzmina, 'open', 'Праздничный концерт творческого центра. Сбор участников в 14:00.'],
    [dirIds[7], typeId('Акция'), levelIds[1], 'Акция «Тёплые варежки» для приюта «Кот и пёс»', '2026-12-26T11:00:00+07:00', 'Холл, корпус 2', 20, tkachenko, 'open', 'Собираем тёплые вещи и отвозим в приют.'],
    [dirIds[9], typeId('Соревнование'), levelIds[0], 'Турнир по фланкировке на Кубок колледжа', '2026-12-27T13:00:00+07:00', 'Спортзал', 16, admin, 'open', 'Внутренний турнир клуба фланкировки.'],
    [dirIds[10], typeId('Конкурс'), levelIds[0], 'Игра КВН «Новогодний кубок»', '2026-12-29T17:00:00+07:00', 'Актовый зал, корпус 1', 40, kuzmina, 'open', 'Открытая игра команд колледжа.'],
    [dirIds[4], typeId('Форум'), levelIds[2], 'Областной форум «Аграрная молодёжь — 2027»', '2027-01-15T10:00:00+07:00', 'Томск, ТГУ, Дворец спорта', 6, admin, 'open', 'Главная встреча сельской молодёжи области. Колледж везёт делегацию из 6 человек.'],
    [dirIds[7], typeId('Акция'), levelIds[1], 'Акция «Подари книгу» для сельских библиотек', '2026-12-17T12:00:00+07:00', 'Корпус 2', 15, tkachenko, 'marking', 'Сбор книг завершён, ждёт отметки участия.'],
    [dirIds[1], typeId('Медиаматериал'), levelIds[2], 'Репортаж с ярмарки «Сибирский урожай»', '2026-12-12T09:00:00+07:00', 'Томск, «Томск-Экспо»', 8, laptev, 'done', 'Выезд медиацентра на областную ярмарку.'],
  ] as const
  for (const [dir, type, level, title, starts, place, seats, author, status, description] of events) {
    const row = await db.query<{ id: number }>(
      `insert into events (direction_id, type_id, level_id, title, description, starts_at, place, seats, signup_until, status, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
      [dir, type, level, title, description, starts, place, seats, String(starts).slice(0, 10), status, author],
    )
    if (title.includes('Зимний') || title.includes('форум')) {
      await db.query(`insert into event_participants (event_id, user_id, signup) values ($1, $2, 'registered')`, [row.rows[0].id, anna])
    }
    if (title.includes('форум')) {
      for (const key of ['melnikov', 'kovaleva', 'frolov']) {
        await db.query(`insert into event_participants (event_id, user_id, signup) values ($1, $2, 'registered')`, [row.rows[0].id, ids[key]])
      }
    }
    const crowd: Record<string, string[]> = {
      'Зимний': ['yakovleva', 'guseva', 'karpova', 'novikova', 'lebedeva', 'frolov', 'smirnov', 'orlova', 'belov', 'tarasov', 'kuznetsov', 'morozova', 'abdullaev', 'zaitsev', 'kovaleva', 'melnikov', 'yakovleva'],
      'варежки': ['smirnov', 'kovaleva', 'frolov', 'lebedeva', 'guseva', 'orlova', 'morozova', 'kuznetsov'],
      'фланкировке': ['tarasov', 'abdullaev', 'melnikov', 'belov', 'zaitsev', 'frolov', 'smirnov', 'orlova', 'kuznetsov', 'morozova'],
      'КВН': ['novikova', 'yakovleva', 'zaitsev', 'guseva', 'karpova'],
    }
    const pack = Object.entries(crowd).find(([part]) => title.includes(part))?.[1] ?? []
    for (const key of [...new Set(pack)]) {
      if (!ids[key] || ids[key] === anna) continue
      await db.query(`insert into event_participants (event_id, user_id, signup) values ($1, $2, 'registered') on conflict do nothing`, [row.rows[0].id, ids[key]])
    }
    if (title.includes('ярмарки')) {
      for (const key of ['anna', 'zaitsev', 'karpova', 'yakovleva', 'smirnov']) {
        await db.query(
          `insert into event_participants (event_id, user_id, signup, attended, role_id, credited) values ($1, $2, 'registered', true, $3, true)`,
          [row.rows[0].id, ids[key], roleIds[0]],
        )
      }
    }
    if (status === 'marking') {
      await db.query(`insert into event_participants (event_id, user_id, signup, attended, role_id) values ($1, $2, 'registered', true, $3)`, [
        row.rows[0].id,
        anna,
        roleIds[0],
      ])
      await db.query(`insert into event_participants (event_id, user_id, signup) values ($1, $2, 'registered')`, [row.rows[0].id, ids.smirnov])
      for (const key of ['kovaleva', 'karpova', 'tarasov', 'guseva', 'abdullaev', 'lebedeva', 'yakovleva']) {
        await db.query(`insert into event_participants (event_id, user_id, signup, attended, role_id) values ($1, $2, 'registered', $3, $4)`, [
          row.rows[0].id,
          ids[key],
          key !== 'tarasov' && key !== 'lebedeva',
          key !== 'tarasov' && key !== 'lebedeva' ? roleIds[0] : null,
        ])
      }
    }
  }

  await db.query(
    `insert into tasks (direction_id, title, points, due_on, open_signup, created_by)
     values ($1, 'Снять и смонтировать короткий ролик о концерте «Зимний ТАКт»', 6, '2026-12-27', false, $2),
            ($3, 'Помочь с регистрацией гостей на концерте', 3, '2026-12-24', false, $4),
            ($5, 'Разобрать и отсортировать собранные вещи для приюта', 4, '2026-12-28', true, $6),
            ($1, 'Подготовить пост-анонс форума для группы ВК', 3, '2026-12-22', false, $2)`,
    [dirIds[1], laptev, dirIds[0], kuzmina, dirIds[7], tkachenko],
  )
  const taskRows = await db.query<{ id: number; title: string }>(`select id, title from tasks order by id`)
  const taskId = (part: string) => Number(taskRows.rows.find((t) => t.title.includes(part))?.id)
  await db.query(`insert into task_assignees (task_id, user_id, status) values ($1, $2, 'assigned')`, [taskId('ролик'), anna])
  await db.query(`insert into task_assignees (task_id, user_id, status, proof) values ($1, $2, 'review', 'Список гостей сдан')`, [taskId('регистрацией'), anna])
  await db.query(`insert into task_assignees (task_id, user_id, status, proof, comment) values ($1, $2, 'returned', 'Черновик поста', 'Добавь дату и место проведения в первый абзац')`, [taskId('пост-анонс'), anna])

  await db.query(
    `insert into claims (user_id, direction_id, title, happened_on, level_id, role_id, description, status, comment, suggested_points, awarded_points)
     values
      ($1, $2, 'Областной конкурс чтецов «Живое слово»', '2026-12-14', $3, $4, 'Диплом II степени', 'review', '', 30, null),
      ($1, $5, 'Донорская акция «Капля жизни»', '2026-12-05', $6, $7, 'Справка участника', 'approved', 'Спасибо за участие!', 10, 10),
      ($1, $8, 'Публикация в газете «Томский вестник»', '2026-12-02', $3, $7, 'Текст статьи', 'returned', 'Приложи ссылку на статью или скан страницы с фамилией автора', 20, null),
      ($1, $2, 'Флешмоб в торговом центре', '2026-11-20', $6, $7, 'Видео', 'rejected', 'Мероприятие не согласовано с колледжем', 10, null),
      ($9, $10, 'Всероссийская олимпиада по ветеринарии, отборочный тур', '2026-12-11', $11, $7, 'Протокол', 'review', '', 40, null),
      ($12, $13, 'Городской турнир по фланкировке «Казачья удаль»', '2026-12-13', $6, $14, 'Грамота победителя', 'review', '', 20, null),
      ($15, $8, 'Статья о студенческой практике на сайте Минсельхоза', '2026-12-09', $3, $7, 'Ссылка на публикацию', 'review', '', 20, null)`,
    [anna, dirIds[0], levelIds[2], roleIds[1], dirIds[7], levelIds[1], roleIds[0], dirIds[1], ids.lebedeva, dirIds[2], levelIds[4], ids.tarasov, dirIds[9], roleIds[2], ids.karpova],
  )

  const shop = [
    ['Цветная печать, 10 листов А4', 15, null, 3, 'semester', false],
    ['Значок колледжа', 20, 47, 1, 'semester', false],
    ['Блокнот и ручка «ТАК»', 30, 24, 1, 'semester', false],
    ['Термокружка с символикой', 80, 0, 1, 'year', false],
    ['Футболка с символикой', 120, 13, 1, 'year', true],
    ['Худи «Томский аграрный»', 250, 7, 1, 'year', true],
  ] as const
  for (const [name, price, stock, limit, period, size] of shop) {
    await db.query(
      `insert into shop_items (name, description, price, stock, limit_count, limit_period, needs_size)
       values ($1, 'Поощрение колледжа', $2, $3, $4, $5, $6)`,
      [name, price, stock, limit, period, size],
    )
  }

  const items = await db.query<{ id: number; name: string }>(`select id, name from shop_items order by id`)
  const itemId = (part: string) => Number(items.rows.find((item) => item.name.includes(part))?.id)
  const notebookOrder = await purchase(db, { studentId: anna, itemId: itemId('Блокнот'), semesterId })
  const printOrder = await purchase(db, { studentId: anna, itemId: itemId('печат'), semesterId })
  await db.query(`update orders set created_at = '2026-11-28T12:00:00+07:00', status = 'issued' where id = $1`, [printOrder])
  await db.query(`update orders set created_at = '2026-12-20T12:00:00+07:00' where id = $1`, [notebookOrder])
  await db.query(`update ledger_entries set created_at = '2026-11-28T12:00:00+07:00' where source = $1`, [`order:${printOrder}`])
  await db.query(`update ledger_entries set created_at = '2026-12-20T12:00:00+07:00' where source = $1`, [`order:${notebookOrder}`])
  const ready = await purchase(db, { studentId: ids.kovaleva, itemId: itemId('Значок'), semesterId })
  await db.query(`update orders set status = 'ready', created_at = '2026-12-19T12:00:00+07:00' where id = $1`, [ready])
  const shirt = await purchase(db, { studentId: ids.zaitsev, itemId: itemId('Футболка'), semesterId, size: 'M' })
  await db.query(`update orders set created_at = '2026-12-21T12:00:00+07:00' where id = $1`, [shirt])
  await db.query(`update ledger_entries set created_at = '2026-12-19T12:00:00+07:00' where source = $1`, [`order:${ready}`])
  await db.query(`update ledger_entries set created_at = '2026-12-21T12:00:00+07:00' where source = $1`, [`order:${shirt}`])

  await db.query(`delete from notifications`)
  await db.query(
    `insert into notifications (user_id, text, created_at) values
      ($1, 'Заказ на блокнот оформлен. Напишем, когда он будет готов к выдаче.', '2026-12-20T12:20:00+07:00'),
      ($1, 'Новое мероприятие в «Просто ТАК»: акция «Тёплые варежки», 26 декабря.', '2026-12-23T18:10:00+07:00'),
      ($1, '+20 баллов за репортаж с ярмарки «Сибирский урожай».', '2026-12-18T15:00:00+07:00'),
      ($1, 'Отменено начисление 10 баллов за субботник: баллы уже начислены по отметке участия.', '2026-12-10T16:00:00+07:00'),
      ($1, 'Заявку «Публикация в газете „Томский вестник“» вернули на доработку.', '2026-12-04T11:00:00+07:00')`,
    [anna],
  )
  await db.query(`update notifications set read = true where text not like 'Заказ%' and text not like 'Новое%'`)
  await db.query(`update users set created_at = now() - interval '2 days' where email in ('liza@tak.local', 'ilya@tak.local', 'nina@tak.local')`)
  await db.query(`insert into group_roster (group_id, full_name) values ($1, 'Савельев Илья Петрович')`, [groupIds['МХ-25']])
  void collegeId
}
