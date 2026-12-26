import {
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ClipboardList,
  FileCheck2,
  History,
  Layers,
  LayoutDashboard,
  ListChecks,
  Package,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  UserCheck,
  UserCog,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { api, download, post } from './api'
import type { Me, Meta } from './student'
import { Avatar, DirChip, Stamp } from './ui'

type Page =
  | 'dashboard' | 'verify' | 'claims' | 'orders' | 'events' | 'marking' | 'tasks'
  | 'students' | 'staff' | 'ledger' | 'special' | 'results' | 'shop' | 'directions'
  | 'scale' | 'semesters' | 'audit'

const titles: Record<Page, string> = {
  dashboard: 'Рабочий стол',
  verify: 'Верификация',
  claims: 'Заявки',
  orders: 'Заказы',
  events: 'Мероприятия',
  marking: 'Отметка участия',
  tasks: 'Поручения',
  students: 'Студенты',
  staff: 'Сотрудники',
  ledger: 'Журнал операций',
  special: 'Особое начисление',
  results: 'Рейтинги и итоги',
  shop: 'Магазин',
  directions: 'Справочники',
  scale: 'Шкала баллов',
  semesters: 'Семестры',
  audit: 'Журнал действий',
}

const statusLabel: Record<string, string> = {
  open: 'Запись открыта',
  marking: 'Ждёт отметки',
  done: 'Баллы начислены',
  draft: 'Черновик',
  placed: 'Оформлен',
  ready: 'Готов к выдаче',
  issued: 'Выдан',
  cancelled: 'Отменён',
  active: 'Активен',
  pending: 'Ждёт проверки',
  rejected: 'Отклонён',
  review: 'На проверке',
  returned: 'Доработать',
  approved: 'Начислено',
  assigned: 'В работе',
}

function when(value: string) {
  return new Date(value).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

function day(value: string) {
  return new Date(value).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}

export function StaffApp({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const admin = me.user.roles.includes('admin')
  const [page, setPage] = useState<Page>('dashboard')
  const [counts, setCounts] = useState({ verify: 0, claims: 0, orders: 0 })
  const [q, setQ] = useState('')
  const [eventId, setEventId] = useState<number | null>(null)
  useEffect(() => { api<typeof counts>('/api/staff/dashboard').then(setCounts).catch(() => {}) }, [page])
  const nav: { group?: string; items: { id: Page; label: string; icon: ReactNode; count?: number; admin?: boolean; also?: Page[] }[] }[] = [
    { items: [{ id: 'dashboard', label: 'Рабочий стол', icon: <LayoutDashboard size={19} /> }] },
    { group: 'Очереди', items: [
      { id: 'verify', label: 'Верификация', icon: <UserCheck size={19} />, count: counts.verify, admin: true },
      { id: 'claims', label: 'Заявки', icon: <FileCheck2 size={19} />, count: counts.claims },
      { id: 'orders', label: 'Заказы', icon: <Package size={19} />, count: counts.orders, admin: true },
    ] },
    { group: 'Активности', items: [
      { id: 'events', label: 'Мероприятия', icon: <CalendarDays size={19} />, also: ['marking'] },
      { id: 'tasks', label: 'Поручения', icon: <ListChecks size={19} /> },
    ] },
    { group: 'Люди', items: [
      { id: 'students', label: 'Студенты', icon: <Users size={19} /> },
      { id: 'staff', label: 'Сотрудники', icon: <UserCog size={19} />, admin: true },
    ] },
    { group: 'Баллы', items: [
      { id: 'ledger', label: 'Журнал операций', icon: <ClipboardList size={19} />, also: ['special'] },
      { id: 'results', label: 'Рейтинги и итоги', icon: <Trophy size={19} /> },
    ] },
    { group: 'Настройки', items: [
      { id: 'shop', label: 'Магазин', icon: <ShoppingBag size={19} />, admin: true },
      { id: 'directions', label: 'Справочники', icon: <Layers size={19} />, admin: true },
      { id: 'scale', label: 'Шкала баллов', icon: <SlidersHorizontal size={19} /> },
      { id: 'semesters', label: 'Семестры', icon: <CalendarRange size={19} />, admin: true },
      { id: 'audit', label: 'Журнал действий', icon: <History size={19} />, admin: true },
    ] },
  ]
  const items = nav.flatMap((g) => g.items).filter((it) => admin || !it.admin)
  const open = (next: Page) => setPage(next)
  return (
    <div className="live-desk">
      <div className="mobile-nav">
        {items.map((it) => <button key={it.id} className={page === it.id || it.also?.includes(page) ? 'on' : undefined} onClick={() => open(it.id)}>{it.label}</button>)}
        <button onClick={async () => { await post('/api/auth/logout'); onLogout() }}>Выйти</button>
      </div>
      <div className="desk">
        <aside className="side">
          <div className="brand">
            <span className="brand-mark">ТАК</span>
            <span><b>Актив ТАК</b><small>Управление</small></span>
          </div>
          {nav.map((g, i) => (
            <div key={i}>
              {g.group && <h6>{g.group}</h6>}
              {g.items.filter((it) => admin || !it.admin).map((it) => (
                <button key={it.id} className={page === it.id || it.also?.includes(page) ? 'on' : undefined} onClick={() => open(it.id)}>
                  {it.icon}{it.label}{it.count ? <span className="count">{it.count}</span> : null}
                </button>
              ))}
            </div>
          ))}
          <button style={{ marginTop: 'auto' }} onClick={async () => { await post('/api/auth/logout'); onLogout() }}>Выйти</button>
        </aside>
        <div className="main">
          <header className="deskbar">
            <span className="semester-pill"><i />{me.semester?.title ?? 'Семестр'} · до {me.semester ? new Date(me.semester.ends_on).toLocaleDateString('ru-RU') : ''}</span>
            <span className="dinput search">
              <Search size={17} color="var(--moss)" />
              <input value={q} onChange={(e) => { setQ(e.target.value); setPage('students') }} placeholder="Студент, группа, мероприятие" />
            </span>
            <span className="me-box">
              <span style={{ textAlign: 'right' }}>
                <b style={{ fontWeight: 600 }}>{me.user.name.split(' ').reverse().join(' ')}</b>
                <small>{admin ? 'Администратор' : 'Модератор'}</small>
              </span>
              <Avatar name={me.user.name.split(' ').reverse().join(' ')} size={38} />
            </span>
          </header>
          <div className="page">
            <StaffPage page={page} admin={admin} query={q} go={open} me={me} eventId={eventId} setEventId={setEventId} />
          </div>
        </div>
      </div>
    </div>
  )
}

function Head({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children && <div className="actions">{children}</div>}
    </div>
  )
}

function StaffPage({ page, admin, query, go, me, eventId, setEventId }: { page: Page; admin: boolean; query: string; go: (p: Page) => void; me: Me; eventId: number | null; setEventId: (id: number | null) => void }) {
  if (page === 'dashboard') return <Dash go={go} admin={admin} me={me} />
  if (page === 'verify') return <Verify />
  if (page === 'claims') return <Claims />
  if (page === 'events') return <Events go={go} setEventId={setEventId} me={me} />
  if (page === 'marking') return <Marking eventId={eventId} go={go} />
  if (page === 'tasks') return <Tasks me={me} />
  if (page === 'students') return <Students query={query} me={me} />
  if (page === 'staff') return <StaffList />
  if (page === 'ledger') return <Ledger admin={admin} go={go} />
  if (page === 'special') return <Special go={go} />
  if (page === 'results') return <Results admin={admin} />
  if (page === 'orders') return <Orders />
  if (page === 'shop') return <Shop />
  if (page === 'directions') return <Directions />
  if (page === 'scale') return <Scale admin={admin} />
  if (page === 'semesters') return <Semesters admin={admin} />
  if (page === 'audit') return <Audit />
  return <Head title={titles[page]} />
}

function Dash({ go, admin, me }: { go: (p: Page) => void; admin: boolean; me: Me }) {
  const [data, setData] = useState<any>(null)
  useEffect(() => { api('/api/staff/dashboard').then(setData) }, [])
  const first = me.user.name.split(' ')[1] ?? me.user.name
  const tiles = [
    admin && { id: 'verify' as Page, label: 'Ждут верификации', n: data?.verify ?? 0, sub: 'Проверьте группу и согласие', icon: <UserCheck size={20} />, warn: true },
    { id: 'claims' as Page, label: 'Заявки на проверке', n: data?.claims ?? 0, sub: 'Одобрение начисляет баллы по шкале', icon: <FileCheck2 size={20} /> },
    { id: 'events' as Page, label: 'Мероприятия ждут отметки', n: data?.marking ?? 0, sub: (data?.markingTitles ?? []).join(', ') || 'Отметьте участников', icon: <CalendarDays size={20} /> },
    admin && { id: 'orders' as Page, label: 'Новые заказы', n: data?.orders ?? 0, sub: `И ${data?.readyOrders ?? 0} ждут выдачи`, icon: <Package size={20} /> },
  ].filter(Boolean) as { id: Page; label: string; n: number; sub: string; icon: ReactNode; warn?: boolean }[]
  const max = Math.max(1, ...(data?.directions.map((d: any) => d.points) ?? [1]))
  const total = data?.directions.reduce((a: number, d: any) => a + d.points, 0) ?? 0
  const days = me.semester ? Math.max(0, Math.ceil((new Date(me.semester.ends_on).getTime() - Date.now()) / 86400000)) : 0
  return (
    <>
      <Head title={`Добрый день, ${first}`} sub={`До конца семестра ${days} дн. Окно поздних заявок — 14 дней после закрытия.`} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16 }}>
        {tiles.map((t) => (
          <button key={t.id} className="panel" onClick={() => go(t.id)} style={{ textAlign: 'left', padding: 18, display: 'flex', flexDirection: 'column', gap: 10, borderColor: t.warn ? '#f0d9a6' : undefined }}>
            <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', color: 'var(--moss)' }}>
              <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--ink-2)' }}>{t.label}</span>{t.icon}
            </span>
            <span className="num" style={{ fontSize: 38, fontWeight: 600, lineHeight: 1 }}>{t.n}</span>
            <span style={{ fontSize: 13, color: t.warn ? 'var(--amber)' : 'var(--moss)' }}>{t.sub}</span>
          </button>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: 16, marginTop: 16 }}>
        <div className="panel">
          <div className="panel-h">
            <h3>Баллы по направлениям за семестр</h3>
            <span style={{ fontSize: 13.5, color: 'var(--moss)' }}>всего <b className="num" style={{ color: 'var(--ink)' }}>{total.toLocaleString('ru-RU')}</b></span>
          </div>
          <div className="panel-b" style={{ display: 'grid', gap: 11 }}>
            {data?.directions.map((d: any) => (
              <div key={d.short} style={{ display: 'grid', gridTemplateColumns: '160px 1fr 60px', alignItems: 'center', gap: 14, fontSize: 14 }}>
                <span>{d.short}</span>
                <span className="bar"><i style={{ width: `${(d.points / max) * 100}%`, background: d.color }} /></span>
                <span className="num" style={{ textAlign: 'right', fontWeight: 600 }}>{d.points.toLocaleString('ru-RU')}</span>
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          <div className="board" style={{ padding: 22 }}>
            <div style={{ fontSize: 14, color: '#b9cec3' }}>{me.semester?.title ?? 'Семестр'}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px 12px', marginTop: 16 }}>
              {[
                [data?.students ?? 0, 'студентов в рейтинге'],
                [data?.credits ?? 0, 'начислений'],
                [data?.exchanges ?? 0, 'обменов в магазине'],
                [data?.eventsDone ?? 0, 'мероприятие проведено'],
              ].map(([v, l]) => (
                <div key={String(l)}>
                  <div className="num" style={{ fontSize: 28, fontWeight: 600, color: 'var(--wheat)' }}>{v}</div>
                  <div style={{ fontSize: 13, color: '#d5e2da' }}>{l}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="panel">
            <div className="panel-h"><h3>Ближайшие мероприятия</h3></div>
            {(data?.upcoming ?? []).map((e: any) => (
              <div key={e.id} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '11px 20px', borderTop: '1px solid var(--line-2)', fontSize: 14 }}>
                <span style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, background: e.color }} />
                <span style={{ flex: 1 }}>{e.title}</span>
                <span style={{ color: 'var(--moss)', whiteSpace: 'nowrap' }}>{day(e.starts_at)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="panel" style={{ marginTop: 16 }}>
        <div className="panel-h">
          <h3>Последние операции</h3>
          <button className="dbtn link" onClick={() => go('ledger')}>Весь журнал</button>
        </div>
        <table className="table">
          <tbody>
            {(data?.recent ?? []).map((e: any) => (
              <tr key={e.id}>
                <td style={{ width: 80 }}><Stamp kind={e.kind} rating={e.rating_delta} wallet={e.wallet_delta} /></td>
                <td>
                  <div style={{ fontWeight: 500 }}>{e.last_name} {e.first_name}{e.group_code ? `, ${e.group_code}` : ''}</div>
                  <div className="muted" style={{ fontSize: 13 }}>{e.title}</div>
                </td>
                <td>{e.short ? <DirChip short={e.short} color="#5e7a6b" /> : <span className="muted">Магазин</span>}</td>
                <td className="muted r">{when(e.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Verify() {
  const [rows, setRows] = useState<any[]>([])
  const [sel, setSel] = useState<number | null>(null)
  const [reason, setReason] = useState('Нет в списке группы')
  const [parentOk, setParentOk] = useState(false)
  const [error, setError] = useState('')
  const load = () => api<any[]>('/api/staff/verify').then((list) => { setRows(list); setSel((id) => id ?? list[0]?.id ?? null) }).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  const row = rows.find((item) => item.id === sel) ?? rows[0]
  const age = row ? Math.floor((Date.now() - new Date(row.birth_date).getTime()) / 31557600000) : 0
  return (
    <>
      <Head title="Верификация" sub="Проверьте, что человек действительно учится в указанной группе" />
      {error && <p className="error">{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 440px) 1fr', gap: 16, alignItems: 'start' }}>
        <div className="panel">
          {rows.map((item, i) => (
            <button key={item.id} onClick={() => { setSel(item.id); setParentOk(false) }} style={{ display: 'flex', gap: 12, width: '100%', textAlign: 'left', padding: '14px 18px', border: 0, borderTop: i ? '1px solid var(--line-2)' : undefined, background: item.id === row?.id ? '#f4f8f5' : 'transparent', boxShadow: item.id === row?.id ? 'inset 3px 0 0 var(--spruce)' : undefined }}>
              <Avatar name={`${item.first_name} ${item.last_name}`} size={40} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 14.5 }}>{item.last_name} {item.first_name} {item.middle_name}</div>
                <div style={{ fontSize: 13, color: 'var(--moss)', margin: '3px 0 8px' }}>{item.group_code} · {day(item.created_at)}</div>
                {item.in_roster ? <span className="pill ok">Есть в списке группы</span> : <span className="pill bad">Нет в списке группы</span>}
              </div>
            </button>
          ))}
          {!rows.length && <div className="panel-b">Очередь пуста</div>}
        </div>
        {row && (
          <div className="panel">
            <div className="panel-h">
              <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                <Avatar name={`${row.first_name} ${row.last_name}`} size={52} />
                <div>
                  <h3 style={{ fontSize: 19 }}>{row.last_name} {row.first_name} {row.middle_name}</h3>
                  <div style={{ fontSize: 13.5, color: 'var(--moss)', marginTop: 3 }}>Заявка от {day(row.created_at)}</div>
                </div>
              </div>
              {row.in_roster ? <span className="pill ok">Есть в списке группы</span> : <span className="pill bad">Нет в списке группы</span>}
            </div>
            <div className="panel-b">
              <dl className="kv">
                <dt>Группа</dt><dd>{row.group_code} · {row.specialty} · {row.course} курс</dd>
                <dt>Дата рождения</dt><dd>{new Date(row.birth_date).toLocaleDateString('ru-RU')} · <b>{age} лет</b></dd>
                <dt>Почта</dt><dd>{row.email} <span className="pill ok" style={{ marginLeft: 6 }}>подтверждена</span></dd>
                <dt>Направления</dt><dd>{row.directions || 'не выбраны'}</dd>
                <dt>Список группы</dt><dd>{row.in_roster ? `${row.last_name} ${row.first_name} ${row.middle_name} — есть в списке` : 'Совпадения в списке группы нет'}</dd>
              </dl>
              {age < 18 && (
                <div className="note warn" style={{ marginTop: 20 }}>
                  Студенту {age} лет. Одобрить можно после того, как получено письменное согласие законного представителя.
                </div>
              )}
              {age < 18 && (
                <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14, fontSize: 14.5 }}>
                  <input type="checkbox" checked={parentOk} onChange={(e) => setParentOk(e.target.checked)} />
                  Согласие родителя получено, оригинал в папке группы
                </label>
              )}
            </div>
            <div className="modal-foot" style={{ justifyContent: 'space-between' }}>
              <select value={reason} onChange={(e) => setReason(e.target.value)} style={{ width: 280 }}>
                <option>Нет в списке группы</option>
                <option>Нет согласия родителя</option>
                <option>Данные не совпали</option>
              </select>
              <span style={{ display: 'flex', gap: 10 }}>
                <button className="dbtn bad" onClick={async () => { try { await post(`/api/staff/verify/${row.id}`, { approve: false, reason }); setSel(null); load() } catch (e) { setError(e instanceof Error ? e.message : 'Ошибка') } }}>Отклонить</button>
                <button className="dbtn ok" disabled={age < 18 && !parentOk} onClick={async () => { await post(`/api/staff/verify/${row.id}`, { approve: true }); setSel(null); load() }}><Check size={16} /> Одобрить</button>
              </span>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

function Claims() {
  const [scope, setScope] = useState('review')
  const [rows, setRows] = useState<any[]>([])
  const [sel, setSel] = useState<number | null>(null)
  const [comment, setComment] = useState('')
  const [error, setError] = useState('')
  const load = () => api<any[]>(`/api/staff/claims?scope=${scope}`).then((list) => { setRows(list); setSel((id) => list.some((row) => row.id === id) ? id : list[0]?.id ?? null) })
  useEffect(() => { load() }, [scope])
  const row = rows.find((item) => item.id === sel)
  async function act(action: 'approve' | 'return' | 'reject') {
    if (!row) return
    try {
      await post(`/api/staff/claims/${row.id}`, { action, comment })
      setComment('')
      load()
    } catch (e) { setError(e instanceof Error ? e.message : 'Ошибка') }
  }
  return (
    <>
      <Head title="Заявки на баллы" sub="Студенты сообщают о достижениях, которые вы не отмечали сами" />
      <div className="toolbar">
        {[['review', 'На проверке'], ['returned', 'Возвращены'], ['done', 'Решённые']].map(([id, label]) => (
          <button key={id} className={scope === id ? 'filter on' : 'filter'} onClick={() => setScope(id)}>{label}</button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 430px) 1fr', gap: 16, alignItems: 'start' }}>
        <div className="panel">
          {rows.map((c, i) => (
            <button key={c.id} onClick={() => setSel(c.id)} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '14px 18px', border: 0, borderTop: i ? '1px solid var(--line-2)' : undefined, background: c.id === row?.id ? '#f4f8f5' : 'transparent', boxShadow: c.id === row?.id ? 'inset 3px 0 0 var(--spruce)' : undefined }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontWeight: 600, fontSize: 14.5, lineHeight: 1.35 }}>{c.title}</span>
                <span className="num" style={{ fontWeight: 600, color: 'var(--spruce)' }}>+{c.suggested_points}</span>
              </div>
              <div style={{ fontSize: 13, color: 'var(--moss)', margin: '5px 0 8px' }}>{c.last_name} {c.first_name}, {c.group_code}</div>
              <DirChip short={c.short} color={c.color} />
            </button>
          ))}
          {!rows.length && <div className="panel-b">В этой очереди пусто</div>}
        </div>
        {row && (
          <div className="panel">
            <div className="panel-h">
              <div>
                <h3 style={{ fontSize: 19 }}>{row.title}</h3>
                <div style={{ fontSize: 13.5, color: 'var(--moss)', marginTop: 4 }}>{row.last_name} {row.first_name}, {row.group_code} · {row.level} · {row.role}</div>
              </div>
              <DirChip short={row.short} color={row.color} />
            </div>
            <div className="panel-b">
              <div style={{ height: 160, borderRadius: 14, background: 'linear-gradient(165deg, #f9f0da, #ead6a6)', border: '1px solid #e3cf9e', display: 'grid', placeItems: 'center', color: '#6b4f08', padding: 20, textAlign: 'center' }}>
                {row.description || 'Подтверждение приложено к заявке'}
              </div>
              {row.link && <p><a href={row.link}>{row.link}</a></p>}
              {row.comment && <div className="note" style={{ marginTop: 12 }}>{row.comment}</div>}
              {scope === 'review' && (
                <label className="dfield" style={{ marginTop: 16 }}>
                  <span>Комментарий студенту</span>
                  <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Обязателен при возврате и отклонении" />
                </label>
              )}
            </div>
            {scope === 'review' && (
              <div className="modal-foot" style={{ justifyContent: 'space-between' }}>
                <span style={{ display: 'flex', gap: 10 }}>
                  <button className="dbtn bad" onClick={() => act('reject')}>Отклонить</button>
                  <button className="dbtn ghost" onClick={() => act('return')}>Вернуть на доработку</button>
                </span>
                <button className="dbtn ok" onClick={() => act('approve')}><Check size={16} /> Одобрить и начислить {row.suggested_points}</button>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}

function ownedDirections(meta: Meta | null, me: Me) {
  const admin = me.user.roles.includes('admin')
  return (meta?.directions ?? []).filter((d) => !d.college_wide && (admin || me.user.directions.includes(d.id)))
}

function Events({ go, setEventId, me }: { go: (p: Page) => void; setEventId: (id: number | null) => void; me: Me }) {
  const [rows, setRows] = useState<any[]>([])
  const [meta, setMeta] = useState<Meta | null>(null)
  const [filter, setFilter] = useState('all')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const load = () => api<any[]>('/api/staff/events').then(setRows)
  useEffect(() => { load(); api<Meta>('/api/meta').then(setMeta) }, [])
  const shown = rows.filter((e) => filter === 'all' || e.status === filter)
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    try {
      await post('/api/staff/events', {
        directionId: f.get('directionId'), typeId: f.get('typeId'), levelId: f.get('levelId'), title: f.get('title'),
        startsAt: f.get('startsAt'), place: f.get('place'), description: f.get('description'), seats: f.get('seats'),
      })
      form.reset(); setCreating(false); load()
    } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка') }
  }
  return (
    <>
      <Head title="Мероприятия" sub="Создавайте мероприятия, а после — отмечайте участников, чтобы начислить баллы">
        <button className="dbtn" onClick={() => setCreating(!creating)}><Plus size={16} /> Новое мероприятие</button>
      </Head>
      {error && <p className="error">{error}</p>}
      {creating && (
        <form className="panel" onSubmit={create} style={{ marginBottom: 16 }}>
          <div className="panel-b" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <input name="title" required placeholder="Название" />
            <select name="directionId" defaultValue={ownedDirections(meta, me)[0]?.id}>{ownedDirections(meta, me).map((d) => <option key={d.id} value={d.id}>{d.short}</option>)}</select>
            <select name="typeId">{meta?.types.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            <select name="levelId">{meta?.levels.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
            <input name="startsAt" type="datetime-local" required />
            <input name="place" placeholder="Место" />
            <input name="seats" type="number" placeholder="Мест" />
            <input name="description" placeholder="Описание" />
            <button className="dbtn">Создать</button>
          </div>
        </form>
      )}
      <div className="toolbar">
        {[['all', 'Все'], ['marking', 'Ждут отметки'], ['open', 'Запись открыта'], ['done', 'Начислены']].map(([id, label]) => (
          <button key={id} className={filter === id ? 'filter on' : 'filter'} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      <div className="panel">
        <table className="table">
          <thead><tr><th>Мероприятие</th><th>Направление</th><th>Уровень</th><th className="r">Записано</th><th>Статус</th><th /></tr></thead>
          <tbody>
            {shown.map((e) => (
              <tr key={e.id}>
                <td><div style={{ fontWeight: 500 }}>{e.title}</div><div className="muted" style={{ fontSize: 13 }}>{day(e.starts_at)}</div></td>
                <td><DirChip short={e.short} color={e.color} /></td>
                <td>{e.level}</td>
                <td className="r num">{e.seats ? `${e.taken} / ${e.seats}` : e.taken}</td>
                <td><span className={e.status === 'marking' ? 'pill review' : e.status === 'done' ? 'pill ok' : 'pill info'}>{statusLabel[e.status] ?? e.status}</span></td>
                <td className="r">
                  {e.status === 'marking' || e.status === 'open' ? (
                    <button className={e.status === 'marking' ? 'dbtn wheat' : 'dbtn link'} onClick={() => { setEventId(e.id); go('marking') }}>{e.status === 'marking' ? 'Отметить участие' : 'Участники'}</button>
                  ) : <span className="muted">Закрыто</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Marking({ eventId, go }: { eventId: number | null; go: (p: Page) => void }) {
  const [event, setEvent] = useState<any>(null)
  const [people, setPeople] = useState<any[]>([])
  const [meta, setMeta] = useState<Meta | null>(null)
  const [error, setError] = useState('')
  const load = async () => {
    if (!eventId) return
    const list = await api<any[]>('/api/staff/events')
    setEvent(list.find((item) => item.id === eventId) ?? null)
    setPeople(await api(`/api/staff/events/${eventId}/people`))
  }
  useEffect(() => { load(); api<Meta>('/api/meta').then(setMeta) }, [eventId])
  const came = people.filter((p) => p.attended)
  if (!eventId) return <Head title="Отметка участия" sub="Откройте мероприятие из списка." />
  return (
    <>
      <button className="dbtn link" style={{ marginBottom: 10, paddingLeft: 0 }} onClick={() => go('events')}><ChevronLeft size={16} /> Мероприятия</button>
      <Head title={event?.title ?? 'Отметка участия'} sub={event ? `${day(event.starts_at)} · ${event.level}` : ''}>{event && <DirChip short={event.short} color={event.color} />}</Head>
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        <button className="dbtn ghost" onClick={async () => {
          const roleId = meta?.roles[0]?.id
          for (const p of people) await post(`/api/staff/events/${eventId}/mark`, { userId: p.user_id, attended: true, roleId })
          load()
        }}><Check size={16} /> Все записавшиеся участвовали</button>
        <span style={{ marginLeft: 'auto', fontSize: 14, color: 'var(--moss)' }}>Записалось {people.length} · отмечено {came.length}</span>
      </div>
      <div className="panel">
        <table className="table">
          <thead><tr><th>Студент</th><th>Участие</th><th>Роль</th></tr></thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.user_id}>
                <td>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <Avatar name={`${p.first_name} ${p.last_name}`} size={34} />
                    <div><div style={{ fontWeight: 500 }}>{p.last_name} {p.first_name}</div><div className="muted" style={{ fontSize: 13 }}>{p.group_code}</div></div>
                  </div>
                </td>
                <td>
                  <span className="seg" style={{ display: 'inline-grid', width: 230 }}>
                    <button type="button" className={p.attended ? 'on' : undefined} onClick={async () => { await post(`/api/staff/events/${eventId}/mark`, { userId: p.user_id, attended: true, roleId: p.role_id || meta?.roles[0]?.id }); load() }}>Участвовал</button>
                    <button type="button" className={p.attended === false ? 'on' : undefined} onClick={async () => { await post(`/api/staff/events/${eventId}/mark`, { userId: p.user_id, attended: false }); load() }}>Не пришёл</button>
                  </span>
                </td>
                <td>
                  <select defaultValue={p.role_id ?? meta?.roles[0]?.id} onChange={async (e) => { await post(`/api/staff/events/${eventId}/mark`, { userId: p.user_id, attended: true, roleId: Number(e.target.value) }); load() }}>
                    {meta?.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 16 }}>
        <span>Будет начислено участникам по шкале. Каждый получит уведомление.</span>
        <button className="dbtn ok" style={{ marginLeft: 'auto' }} onClick={async () => { try { await post(`/api/staff/events/${eventId}/credit`); go('events') } catch (e) { setError(e instanceof Error ? e.message : 'Ошибка') } }}>Начислить баллы</button>
      </div>
    </>
  )
}

function Tasks({ me }: { me: Me }) {
  const [rows, setRows] = useState<any[]>([])
  const [meta, setMeta] = useState<Meta | null>(null)
  const [comment, setComment] = useState('')
  const [creating, setCreating] = useState(false)
  const load = () => api<any[]>('/api/staff/tasks').then(setRows)
  useEffect(() => { load(); api<Meta>('/api/meta').then(setMeta) }, [])
  const cols = [
    { title: 'В работе', rows: rows.filter((t) => !t.status || t.status === 'assigned' || t.status === 'returned') },
    { title: 'На проверке', rows: rows.filter((t) => t.status === 'review') },
    { title: 'Выполнены', rows: rows.filter((t) => t.status === 'done') },
  ]
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    await post('/api/staff/tasks', { directionId: Number(f.get('directionId')), title: f.get('title'), points: Number(f.get('points')), open: true })
    form.reset(); setCreating(false); load()
  }
  return (
    <>
      <Head title="Поручения" sub="Небольшие задания в направлениях. Цена в баллах видна студенту заранее">
        <button className="dbtn" onClick={() => setCreating(!creating)}><Plus size={16} /> Новое поручение</button>
      </Head>
      {creating && (
        <form className="panel" onSubmit={create} style={{ marginBottom: 16 }}>
          <div className="panel-b" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input name="title" required placeholder="Текст поручения" style={{ flex: 1 }} />
            <select name="directionId" defaultValue={ownedDirections(meta, me)[0]?.id}>{ownedDirections(meta, me).map((d) => <option key={d.id} value={d.id}>{d.short}</option>)}</select>
            <input name="points" type="number" min={1} max={10} defaultValue={4} style={{ width: 80 }} />
            <button className="dbtn">Открыть набор</button>
          </div>
        </form>
      )}
      <div className="kanban">
        {cols.map((c) => (
          <div className="kcol" key={c.title}>
            <h4>{c.title} <span style={{ color: 'var(--moss)' }}>{c.rows.length}</span></h4>
            {c.rows.map((t, i) => (
              <div className="kcard" key={`${t.id}-${t.user_id}-${i}`}>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between' }}>
                  <b style={{ fontWeight: 600, lineHeight: 1.35 }}>{t.title}</b>
                  <span className="stamp earn" style={{ minWidth: 40, height: 28, fontSize: 13 }}>+{t.points}</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--moss)', margin: '6px 0 10px' }}>{t.short}{t.due_on ? ` · до ${day(t.due_on)}` : ''}</div>
                {t.open_signup && !t.user_id ? <span className="pill info">Набор желающих</span> : <span style={{ fontSize: 13 }}>{t.last_name ? `${t.last_name} ${t.first_name}` : 'без исполнителя'}</span>}
                {t.status === 'review' && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                    <button className="dbtn ok" onClick={async () => { await post(`/api/staff/tasks/${t.id}/review`, { userId: t.user_id, approve: true }); load() }}>Подтвердить</button>
                    <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Что доработать" />
                    <button className="dbtn ghost" onClick={async () => { await post(`/api/staff/tasks/${t.id}/review`, { userId: t.user_id, approve: false, comment }); load() }}>Вернуть</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  )
}

function Students({ query, me }: { query: string; me: Me }) {
  const admin = me.user.roles.includes('admin')
  const [q, setQ] = useState(query)
  const [scope, setScope] = useState(admin ? 'all' : 'mine')
  const [rows, setRows] = useState<any[]>([])
  const [card, setCard] = useState<any>(null)
  useEffect(() => { setQ(query) }, [query])
  useEffect(() => { api<any[]>(`/api/staff/students?q=${encodeURIComponent(q)}&scope=${scope}`).then(setRows) }, [q, scope])
  if (card) {
    return (
      <>
        <button className="dbtn link" style={{ paddingLeft: 0 }} onClick={() => setCard(null)}><ChevronLeft size={16} /> Студенты</button>
        <Head title={`${card.profile.last_name} ${card.profile.first_name} ${card.profile.middle_name ?? ''}`} sub={`${card.profile.group_code} · ${card.profile.email}`} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 16, marginBottom: 16 }}>
          {[['Рейтинг', card.rating], ['Кошелёк', card.wallet], ['Записей', card.ledger.length]].map(([l, v]) => (
            <div className="panel" key={String(l)} style={{ padding: 18 }}><div style={{ color: 'var(--moss)', fontSize: 13 }}>{l}</div><div className="num" style={{ fontSize: 32, fontWeight: 600 }}>{v}</div></div>
          ))}
        </div>
        <div className="panel">
          <div className="panel-h"><h3>Операции</h3></div>
          <table className="table"><tbody>{card.ledger.map((e: any) => <tr key={e.id}><td style={{ width: 80 }}><Stamp kind={e.kind} rating={e.rating_delta} wallet={e.wallet_delta} /></td><td>{e.title}</td><td className="muted">{when(e.created_at)}</td></tr>)}</tbody></table>
        </div>
      </>
    )
  }
  return (
    <>
      <Head title="Студенты" sub={scope === 'mine' ? `${rows.filter((s) => s.status === 'active').length} в ваших направлениях` : `${rows.filter((s) => s.status === 'active').length} в списке`} />
      <div className="toolbar">
        <span className="dinput" style={{ width: 300 }}><Search size={16} color="var(--moss)" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Фамилия или группа" /></span>
        {!admin && (
          <>
            <button className={scope === 'mine' ? 'filter on' : 'filter'} onClick={() => setScope('mine')}>Мои направления</button>
            <button className={scope === 'all' ? 'filter on' : 'filter'} onClick={() => setScope('all')}>Все студенты</button>
          </>
        )}
      </div>
      <div className="panel">
        <table className="table">
          <thead><tr><th>Место</th><th>Студент</th><th>Группа</th><th>Направления</th><th className="r">Семестр</th><th className="r">Кошелёк</th><th className="r">Активностей</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} style={{ cursor: 'pointer' }} onClick={async () => setCard(await api(`/api/staff/students/${s.id}`))}>
                <td className="num muted">{s.place ?? '—'}</td>
                <td><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><Avatar name={`${s.first_name} ${s.last_name}`} size={32} />{s.last_name} {s.first_name}</div></td>
                <td>{s.group_code}</td>
                <td>{s.directions || '—'}</td>
                <td className="r num">{s.rating}</td>
                <td className="r num">{s.wallet}</td>
                <td className="r num">{s.activities}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function StaffList() {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => { api<any[]>('/api/staff/people').then(setRows) }, [])
  return (
    <>
      <Head title="Сотрудники" sub="Администратор и модераторы направлений" />
      <div className="panel">
        <table className="table">
          <thead><tr><th>Почта</th><th>Роли</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td>{r.email}</td><td>{(r.roles ?? []).join(', ')}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  )
}

function Ledger({ admin, go }: { admin: boolean; go: (p: Page) => void }) {
  const [rows, setRows] = useState<any[]>([])
  const [filter, setFilter] = useState('all')
  const [scope, setScope] = useState(admin ? 'all' : 'mine')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const load = () => api<any[]>(`/api/staff/ledger?scope=${scope}`).then(setRows)
  useEffect(() => { load() }, [scope])
  const shown = rows.filter((e) => filter === 'all' || (filter === 'earn' && (e.kind === 'earn' || e.kind === 'special')) || e.kind === filter || (filter === 'purchase' && (e.kind === 'purchase' || e.kind === 'refund')))
  return (
    <>
      <Head title="Журнал операций" sub={scope === 'mine' ? 'Операции ваших направлений. Записи не удаляются и не редактируются' : 'Все начисления, отмены и покупки. Записи не удаляются и не редактируются'}>
        {admin && <button className="dbtn wheat" onClick={() => go('special')}><Sparkles size={16} /> Особое начисление</button>}
      </Head>
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        {!admin && (
          <>
            <button className={scope === 'mine' ? 'filter on' : 'filter'} onClick={() => setScope('mine')}>Мои направления</button>
            <button className={scope === 'all' ? 'filter on' : 'filter'} onClick={() => setScope('all')}>Все операции</button>
          </>
        )}
        {[['all', 'Все'], ['earn', 'Начисления'], ['special', 'Особые'], ['reversal', 'Отмены'], ['purchase', 'Покупки и возвраты']].map(([id, label]) => (
          <button key={id} className={filter === id ? 'filter on' : 'filter'} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      <div className="panel">
        <table className="table">
          <thead><tr><th /><th>Студент и операция</th><th>Направление</th><th className="r">Рейтинг</th><th className="r">Кошелёк</th><th>Когда</th><th /></tr></thead>
          <tbody>
            {shown.map((e) => (
              <tr key={e.id}>
                <td><Stamp kind={e.kind} rating={e.rating_delta} wallet={e.wallet_delta} /></td>
                <td><div style={{ fontWeight: 500 }}>{e.last_name} {e.first_name}</div><div className="muted" style={{ fontSize: 13 }}>{e.title}{e.reason ? ` · ${e.reason}` : ''}</div></td>
                <td>{e.short ?? 'Магазин'}</td>
                <td className="r num">{e.rating_delta}</td>
                <td className="r num">{e.wallet_delta}</td>
                <td className="muted">{when(e.created_at)}</td>
                <td>{(e.kind === 'earn' || e.kind === 'special') && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="Причина отмены" />
                    <button className="dbtn ghost" onClick={async () => { try { await post(`/api/staff/ledger/${e.id}/reverse`, { reason }); load() } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка') } }}>Отменить</button>
                  </div>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Special({ go }: { go: (p: Page) => void }) {
  const [students, setStudents] = useState<any[]>([])
  const [error, setError] = useState('')
  useEffect(() => { api<any[]>('/api/staff/students').then(setStudents) }, [])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    try {
      await post('/api/staff/special', { studentId: Number(f.get('studentId')), points: Number(f.get('points')), title: f.get('title'), reason: f.get('reason') })
      go('ledger')
    } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка') }
  }
  return (
    <>
      <button className="dbtn link" style={{ paddingLeft: 0 }} onClick={() => go('ledger')}><ChevronLeft size={16} /> Журнал</button>
      <Head title="Особое начисление" sub="Только администратор и только с причиной. Баллы идут и в рейтинг, и в кошелёк." />
      {error && <p className="error">{error}</p>}
      <form className="panel" onSubmit={submit}>
        <div className="panel-b" style={{ display: 'grid', gap: 10, maxWidth: 520 }}>
          <select name="studentId" required>{students.filter((s) => s.status === 'active').map((s) => <option key={s.id} value={s.id}>{s.last_name} {s.first_name}</option>)}</select>
          <input name="points" type="number" required placeholder="Баллы" />
          <input name="title" required placeholder="За что" />
          <input name="reason" required placeholder="Почему вне шкалы" />
          <button className="dbtn">Начислить</button>
        </div>
      </form>
    </>
  )
}

function Results({ admin }: { admin: boolean }) {
  const [data, setData] = useState<any>(null)
  const load = () => api<any>('/api/staff/results').then(setData)
  useEffect(() => { load() }, [])
  return (
    <>
      <Head title="Рейтинги и итоги" sub="Места за семестр. Выгрузка не меняет баллы.">
        <button className="dbtn" onClick={() => download('/api/staff/results.xlsx', 'itogi.csv')}>Выгрузить в Excel</button>
        {admin && <button className="dbtn" onClick={async () => { if (confirm('Закрыть семестр? Новые начисления остановятся.')) { await post('/api/staff/semesters/close'); load() } }}>Закрыть семестр</button>}
      </Head>
      <div className="panel">
        <table className="table">
          <thead><tr><th>Место</th><th>Студент</th><th>Группа</th><th className="r">Баллы</th></tr></thead>
          <tbody>{data?.overall.map((r: any) => <tr key={r.id}><td>{r.place}</td><td>{r.last_name} {r.first_name}</td><td>{r.group_code}</td><td className="r num">{r.points}</td></tr>)}</tbody>
        </table>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginTop: 16 }}>
        {data?.byDirection.map((block: any) => (
          <div className="panel" key={block.direction}>
            <div className="panel-h"><h3>{block.direction}</h3></div>
            <div className="panel-b">{block.rows.map((r: any) => <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}><span>{r.place}. {r.last_name} {r.first_name}</span><b className="num">{r.points}</b></div>)}</div>
          </div>
        ))}
      </div>
    </>
  )
}

function Orders() {
  const [rows, setRows] = useState<any[]>([])
  const load = () => api<any[]>('/api/staff/orders').then(setRows)
  useEffect(() => { load() }, [])
  const cols = [
    { id: 'placed', title: 'Оформлены', action: 'Собран, к выдаче', next: 'ready' },
    { id: 'ready', title: 'Готовы к выдаче', action: 'Выдан', next: 'issued' },
    { id: 'issued', title: 'Выданы', action: '', next: '' },
  ]
  return (
    <>
      <Head title="Заказы" sub="Баллы списаны в момент заказа. При отмене они вернутся студенту" />
      <div className="kanban">
        {cols.map((c) => {
          const items = rows.filter((o) => o.status === c.id)
          return (
            <div className="kcol" key={c.id}>
              <h4>{c.title} <span style={{ color: 'var(--moss)' }}>{items.length}</span></h4>
              {items.map((o) => (
                <div className="kcard" key={o.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <b>{o.name}{o.size ? ` · ${o.size}` : ''}</b>
                    <span className="num" style={{ fontWeight: 600 }}>{o.price}</span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--moss)', margin: '5px 0 12px' }}>№ {o.id} · {o.last_name} {o.first_name}<br />{when(o.created_at)}</div>
                  {c.action && (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="dbtn" style={{ flex: 1, justifyContent: 'center' }} onClick={async () => { await post(`/api/staff/orders/${o.id}`, { status: c.next }); load() }}>{c.action}</button>
                      <button className="dbtn bad" onClick={async () => { await post(`/api/staff/orders/${o.id}`, { status: 'cancelled' }); load() }}>Отменить</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </>
  )
}

function Shop() {
  const [rows, setRows] = useState<any[]>([])
  const load = () => api<any[]>('/api/staff/shop').then(setRows)
  useEffect(() => { load() }, [])
  return (
    <>
      <Head title="Магазин" sub="Цены, остатки и лимиты. Скрытый товар пропадает из витрины." />
      <div className="panel">
        <table className="table">
          <thead><tr><th>Товар</th><th className="r">Цена</th><th>Остаток</th><th>Лимит</th><th /></tr></thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td className="r num">{item.price}</td>
                <td>{item.stock ?? 'без лимита'}</td>
                <td>{item.limit_count ?? '—'} · {item.limit_period === 'year' ? 'год' : 'семестр'}</td>
                <td><button className="dbtn ghost" onClick={async () => { await post('/api/staff/shop', { id: item.id, name: item.name, price: item.price, stock: item.stock, active: !item.active, limitCount: item.limit_count }); load() }}>{item.active ? 'Скрыть' : 'Показать'}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Directions() {
  const [meta, setMeta] = useState<Meta | null>(null)
  useEffect(() => { api<Meta>('/api/meta').then(setMeta) }, [])
  return (
    <>
      <Head title="Справочники" sub="Направления колледжа и их цвета в рейтинге" />
      <div className="panel">
        <table className="table">
          <thead><tr><th>Направление</th><th>Коротко</th><th>Метка</th></tr></thead>
          <tbody>{meta?.directions.map((d) => <tr key={d.id}><td><DirChip short={d.name} color={d.color} /></td><td>{d.short}</td><td>{d.mark}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  )
}

function Scale({ admin }: { admin: boolean }) {
  const [data, setData] = useState<{ rules: any[]; special: any[] } | null>(null)
  const [meta, setMeta] = useState<Meta | null>(null)
  const load = () => api<typeof data>('/api/scale').then(setData)
  useEffect(() => { load(); api<Meta>('/api/meta').then(setMeta) }, [])
  const levels = useMemo(() => [...new Set(data?.rules.map((r) => r.level) ?? [])], [data])
  return (
    <>
      <Head title="Шкала баллов" sub="Условные значения первого семестра. Покупка рейтинг не уменьшает." />
      <div className="panel">
        <table className="table">
          <thead><tr><th>Уровень</th><th>Участник</th><th>Призёр</th><th>Победитель</th><th>Организатор</th></tr></thead>
          <tbody>
            {levels.map((level) => (
              <tr key={level}>
                <td>{level}</td>
                {['Участник', 'Призёр', 'Победитель', 'Организатор'].map((role) => {
                  const rule = data?.rules.find((r) => r.level === level && r.role === role)
                  const levelId = meta?.levels.find((l) => l.name === level)?.id
                  const roleId = meta?.roles.find((r) => r.name === role)?.id
                  return (
                    <td key={role}>
                      {admin ? <input type="number" defaultValue={rule?.points} style={{ width: 70 }} onBlur={async (e) => { if (levelId && roleId) { await post('/api/staff/scale', { levelId, roleId, points: Number(e.target.value) }); load() } }} /> : rule?.points}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="panel" style={{ marginTop: 16 }}>
        <div className="panel-h"><h3>Особые правила направлений</h3></div>
        <div className="panel-b">{data?.special.map((s) => <div key={s.name} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}><span>{s.name} · {s.short}</span><b>+{s.points}</b></div>)}</div>
      </div>
    </>
  )
}

function Semesters({ admin }: { admin: boolean }) {
  const [rows, setRows] = useState<any[]>([])
  const load = () => api<any[]>('/api/staff/semesters').then(setRows)
  useEffect(() => { load() }, [])
  return (
    <>
      <Head title="Семестры" sub="Рейтинг считается внутри семестра. Кошелёк переходит дальше.">
        {admin && <button className="dbtn" onClick={async () => { if (confirm('Закрыть текущий семестр?')) { await post('/api/staff/semesters/close'); load() } }}>Закрыть семестр</button>}
      </Head>
      <div className="panel">
        <table className="table">
          <thead><tr><th>Семестр</th><th>Начало</th><th>Конец</th><th>Статус</th></tr></thead>
          <tbody>{rows.map((s) => <tr key={s.id}><td>{s.title}</td><td>{day(s.starts_on)}</td><td>{day(s.ends_on)}</td><td>{s.status === 'active' ? 'Идёт' : s.status === 'closed' ? 'Закрыт' : s.status}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  )
}

function Audit() {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => { api<any[]>('/api/staff/audit').then(setRows) }, [])
  return (
    <>
      <Head title="Журнал действий" sub="Кто и что изменил в системе" />
      <div className="panel">
        <table className="table">
          <thead><tr><th>Действие</th><th>Кто</th><th>Деталь</th><th>Когда</th></tr></thead>
          <tbody>{rows.map((a) => <tr key={a.id}><td>{a.action}</td><td>{a.email}</td><td>{a.detail}</td><td className="muted">{when(a.created_at)}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  )
}
