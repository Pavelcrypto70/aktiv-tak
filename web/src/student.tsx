import {
  Bell,
  Calendar,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  CircleCheck,
  Clock,
  CornerUpLeft,
  FileCheck2,
  History,
  Info,
  ListChecks,
  LogOut,
  MapPin,
  Package,
  Printer,
  ScrollText,
  Shirt,
  Users,
  Wallet,
  Award,
  Coffee,
  NotebookPen,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { api, post } from './api'
import { Avatar, DirChip, DirMark, Stamp, TabBar, dateParts, points } from './ui'

export type Me = {
  user: { id: number; email: string; status: string; roles: string[]; name: string; directions: number[] }
  profile: { last_name: string; first_name: string; middle_name: string; group_code: string; specialty: string; course: number; birth_date: string } | null
  memberships: { direction_id: number; short: string; status: string; color: string; mark: string }[]
  semester: { id: number; title: string; ends_on: string } | null
  rating: number
  wallet: number
  year: number
  place: number | null
  total: number
  gap: number
  activities: number
  unread: number
}

export type Meta = {
  groups: { id: number; code: string }[]
  directions: { id: number; name: string; short: string; mark: string; color: string; college_wide: boolean }[]
  levels: { id: number; name: string }[]
  roles: { id: number; name: string }[]
  types: { id: number; name: string }[]
}

type EventRow = {
  id: number
  title: string
  starts_at: string
  place: string
  short: string
  color: string
  mark: string
  level: string
  type: string | null
  seats: number | null
  taken: number
  points_min: number
  points_max: number
  registered: boolean
  status: string
  direction_id: number
  description: string
}

const hues = ['#f3e6c4', '#e7efe8', '#f6e4d6', '#e4eef4', '#efe4f4', '#f4e7ea']

export function StudentApp({ me, onChange }: { me: Me; onChange: () => void }) {
  const [page, setPage] = useState('home')
  const [eventId, setEventId] = useState<number | null>(null)
  const go = (next: string) => {
    setEventId(null)
    setPage(next)
  }
  const nested = ['tasks', 'claims', 'claim', 'profile', 'ledger', 'orders', 'scale', 'notices', 'event'].includes(page)
  return (
    <div className="live-student">
      <div className="screen">
        {page === 'home' && <Home me={me} go={go} openEvent={(id) => { setEventId(id); setPage('event') }} />}
        {page === 'events' && <Events me={me} openEvent={(id) => { setEventId(id); setPage('event') }} />}
        {page === 'event' && eventId && <EventDetail id={eventId} go={go} onChange={onChange} />}
        {page === 'tasks' && <Tasks go={go} />}
        {page === 'claim' && <ClaimForm go={go} />}
        {page === 'claims' && <Claims go={go} />}
        {page === 'rating' && <Rating me={me} />}
        {page === 'shop' && <Shop me={me} go={go} onChange={onChange} />}
        {page === 'orders' && <Orders go={go} onChange={onChange} />}
        {page === 'profile' && <Profile me={me} go={go} onChange={onChange} />}
        {page === 'ledger' && <Ledger go={go} />}
        {page === 'scale' && <Scale go={go} />}
        {page === 'notices' && <Notices go={go} onChange={onChange} />}
        {!nested && <TabBar on={page} go={go} />}
      </div>
    </div>
  )
}

function Home({ me, go, openEvent }: { me: Me; go: (p: string) => void; openEvent: (id: number) => void }) {
  const [home, setHome] = useState<{ events: EventRow[]; ledger: { id: number; title: string; rating_delta: number; wallet_delta: number; kind: string; created_at: string; short: string | null }[]; claims: number; tasks: number } | null>(null)
  useEffect(() => { api<typeof home>('/api/home').then(setHome) }, [me.rating, me.wallet])
  const days = me.semester ? Math.max(0, Math.ceil((new Date(me.semester.ends_on).getTime() - Date.now()) / 86400000)) : 0
  const progress = me.gap > 0 ? Math.max(12, Math.min(96, 100 - me.gap)) : 100
  const next = home?.events[0]
  return (
    <>
      <div className="topbar" style={{ paddingTop: 10 }}>
        <button type="button" className="icon-btn" style={{ border: 0, background: 'transparent', padding: 0 }} onClick={() => go('profile')}>
          <Avatar name={`${me.profile?.first_name ?? ''} ${me.profile?.last_name ?? ''}`} size={42} />
        </button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, color: 'var(--moss)' }}>{me.profile?.group_code} · {me.profile?.specialty}</div>
          <div style={{ fontWeight: 600, fontSize: 17 }}>Привет, {me.profile?.first_name}</div>
        </div>
        <button type="button" className="icon-btn" onClick={() => go('notices')}>
          <Bell size={20} />
          {me.unread > 0 && <span className="dot" />}
        </button>
      </div>
      <div className="scroll pad">
        <div className="board">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 14, color: '#b9cec3' }}>{me.semester?.title.replace(' 2026/27', '')} · ещё {days} дн.</span>
            <span className="pill" style={{ background: 'rgba(233,180,59,.18)', color: 'var(--wheat-2)' }}>{me.place ? `${me.place} место` : 'без места'}</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, margin: '14px 0 4px' }}>
            <span className="num" style={{ fontSize: 64, fontWeight: 600, color: 'var(--wheat)', lineHeight: 1 }}>{me.rating}</span>
            <span style={{ fontSize: 16, color: '#d5e2da' }}>баллов в рейтинге</span>
          </div>
          <div style={{ fontSize: 14, color: '#b9cec3' }}>из {me.total} студентов · {me.activities} {me.activities === 1 ? 'активность' : 'активностей'}</div>
          <div style={{ marginTop: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#d5e2da', marginBottom: 7 }}>
              <span>{me.place && me.place > 1 ? `До ${me.place - 1} места` : 'Вы на первом месте'}</span>
              <b style={{ color: '#fff' }}>{me.gap ? `${me.gap} баллов` : 'лидер'}</b>
            </div>
            <div style={{ height: 8, borderRadius: 4, background: 'rgba(255,255,255,.12)' }}>
              <div style={{ width: `${progress}%`, height: '100%', borderRadius: 4, background: 'var(--wheat)' }} />
            </div>
          </div>
        </div>

        <div className="card row" style={{ marginTop: 12 }}>
          <span style={{ width: 42, height: 42, borderRadius: 14, background: 'var(--wheat-soft)', display: 'grid', placeItems: 'center', color: '#8a6508' }}>
            <Wallet size={21} />
          </span>
          <div className="grow">
            <div className="s" style={{ marginTop: 0 }}>Кошелёк</div>
            <div className="num" style={{ fontSize: 20, fontWeight: 600 }}>{points(me.wallet)}</div>
          </div>
          <button className="btn small ghost" onClick={() => go('shop')}>В магазин</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 10 }}>
          <button type="button" className="card" style={{ padding: '12px 14px', textAlign: 'left' }} onClick={() => go('tasks')}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, fontSize: 15 }}>Поручения</span>
              <ListChecks size={18} color="var(--moss)" />
            </div>
            <div style={{ fontSize: 13, color: home?.tasks ? 'var(--rowan)' : 'var(--moss)', marginTop: 6 }}>{home?.tasks ? `${home.tasks} вернули на доработку` : 'открыть список'}</div>
          </button>
          <button type="button" className="card" style={{ padding: '12px 14px', textAlign: 'left' }} onClick={() => go('claims')}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, fontSize: 15 }}>Мои заявки</span>
              <FileCheck2 size={18} color="var(--moss)" />
            </div>
            <div style={{ fontSize: 13, color: 'var(--amber)', marginTop: 6 }}>{home?.claims ?? 0} на проверке</div>
          </button>
        </div>

        <div className="section-title">
          <h2>Вы записаны</h2>
          <button type="button" onClick={() => go('events')} style={{ border: 0, background: 'none', fontSize: 14, color: 'var(--spruce-3)', fontWeight: 500 }}>Все</button>
        </div>
        {next ? (
          <button type="button" className="card row" style={{ width: '100%', textAlign: 'left' }} onClick={() => openEvent(next.id)}>
            <span className="datebox" style={{ background: next.color }}>
              <b>{dateParts(next.starts_at).day}</b>
              <span>{dateParts(next.starts_at).month}</span>
            </span>
            <div className="grow">
              <div className="t">{next.title}</div>
              <div className="s">{dateParts(next.starts_at).time} · {next.place}</div>
            </div>
          </button>
        ) : <div className="card row"><div className="s">Пока нет ближайших записей</div></div>}

        <div className="section-title">
          <h2>Последние начисления</h2>
          <button type="button" onClick={() => go('ledger')} style={{ border: 0, background: 'none', fontSize: 14, color: 'var(--spruce-3)', fontWeight: 500 }}>История</button>
        </div>
        <div className="list">
          {(home?.ledger ?? []).slice(0, 4).map((e) => (
            <div className="row" key={e.id}>
              <Stamp kind={e.kind} rating={e.rating_delta} wallet={e.wallet_delta} />
              <div className="grow">
                <div className="t" style={{ fontSize: 14.5 }}>{e.title}</div>
                <div className="s">{new Date(e.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })} · {e.short ?? 'Кошелёк'}</div>
              </div>
            </div>
          ))}
        </div>
        <div style={{ height: 20 }} />
      </div>
    </>
  )
}

function Events({ me, openEvent }: { me: Me; openEvent: (id: number) => void }) {
  const [rows, setRows] = useState<EventRow[]>([])
  const [tab, setTab] = useState<'all' | 'mine' | 'past'>('all')
  const [dir, setDir] = useState<number | 'mine' | null>(null)
  useEffect(() => { api<EventRow[]>('/api/events').then(setRows) }, [])
  const now = Date.now()
  const visible = rows.filter((e) => {
    if (tab === 'mine' && !e.registered) return false
    if (tab === 'past' && new Date(e.starts_at).getTime() >= now - 86400000 && e.status === 'open') return false
    if (tab !== 'past' && e.status !== 'open' && tab === 'all' && new Date(e.starts_at).getTime() < now - 86400000) return false
    if (dir === 'mine' && !me.memberships.some((m) => m.direction_id === e.direction_id && m.status === 'confirmed')) return false
    if (typeof dir === 'number' && e.direction_id !== dir) return false
    return true
  })
  return (
    <>
      <div className="topbar">
        <h1>Мероприятия</h1>
      </div>
      <div className="pad" style={{ marginBottom: 12 }}>
        <div className="seg">
          <button type="button" className={tab === 'all' ? 'on' : undefined} onClick={() => setTab('all')}>Все</button>
          <button type="button" className={tab === 'mine' ? 'on' : undefined} onClick={() => setTab('mine')}>Мои · {rows.filter((e) => e.registered).length}</button>
          <button type="button" className={tab === 'past' ? 'on' : undefined} onClick={() => setTab('past')}>Прошедшие</button>
        </div>
      </div>
      <div className="chips" style={{ padding: '0 18px 14px' }}>
        <button type="button" className={dir === null ? 'filter on' : 'filter'} onClick={() => setDir(null)}>Все направления</button>
        <button type="button" className={dir === 'mine' ? 'filter on' : 'filter'} onClick={() => setDir('mine')}>Мои направления</button>
        {me.memberships.map((m) => (
          <button type="button" key={m.direction_id} className={dir === m.direction_id ? 'filter on' : 'filter'} onClick={() => setDir(m.direction_id)}>{m.short}</button>
        ))}
      </div>
      <div className="scroll pad">
        <div style={{ fontSize: 13, color: 'var(--moss)', margin: '2px 0 8px' }}>{tab === 'past' ? 'Прошедшие' : tab === 'mine' ? 'Мои записи' : 'Ближайшие'}</div>
        {visible.map((e) => {
          const d = dateParts(e.starts_at)
          return (
            <button type="button" className="card" key={e.id} style={{ padding: 14, marginBottom: 10, width: '100%', textAlign: 'left' }} onClick={() => openEvent(e.id)}>
              <div style={{ display: 'flex', gap: 12 }}>
                <span className="datebox" style={{ background: e.color }}>
                  <b>{d.day}</b>
                  <span>{d.month}</span>
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 15.5, lineHeight: 1.3 }}>{e.title}</div>
                  <div style={{ fontSize: 13, color: 'var(--moss)', marginTop: 4 }}>{d.time} · {e.place}</div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
                <DirChip short={e.short} color={e.color} />
                <span className="pill wheat">{e.points_min}–{e.points_max} баллов</span>
                <span style={{ marginLeft: 'auto', fontSize: 13, color: 'var(--moss)' }}>
                  {e.registered ? <span className="pill ok"><Check size={13} strokeWidth={3} /> Вы записаны</span> : e.seats ? `Места: ${e.taken} из ${e.seats}` : e.status}
                </span>
              </div>
            </button>
          )
        })}
        <div style={{ height: 20 }} />
      </div>
    </>
  )
}

function EventDetail({ id, go, onChange }: { id: number; go: (p: string) => void; onChange: () => void }) {
  const [data, setData] = useState<{ event: EventRow & { direction: string; level_id: number }; scale: { name: string; points: number }[]; registered: boolean } | null>(null)
  const [error, setError] = useState('')
  const load = () => api<typeof data>(`/api/events/${id}`).then(setData)
  useEffect(() => { load() }, [id])
  if (!data) return <div className="scroll pad">Загрузка…</div>
  const e = data.event
  const when = new Date(e.starts_at)
  return (
    <>
      <div className="scroll">
        <div style={{ background: e.color, color: '#fff', padding: '16px 18px 22px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 22 }}>
            <button type="button" className="back" style={{ background: 'rgba(255,255,255,.18)', border: 0, color: '#fff' }} onClick={() => go('events')}>
              <ChevronLeft size={20} />
            </button>
          </div>
          <span className="chip" style={{ background: 'rgba(255,255,255,.2)', color: '#fff' }}>{e.short} · {e.level}</span>
          <h1 style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 23, lineHeight: 1.18, letterSpacing: '-0.02em', margin: '12px 0 0' }}>{e.title}</h1>
        </div>
        <div className="pad" style={{ paddingTop: 16 }}>
          <div className="list">
            <div className="row">
              <CalendarDays size={20} color="var(--moss)" />
              <div className="grow">
                <div className="t">{when.toLocaleString('ru-RU', { day: 'numeric', month: 'long', weekday: 'long', hour: '2-digit', minute: '2-digit' })}</div>
              </div>
            </div>
            <div className="row">
              <MapPin size={20} color="var(--moss)" />
              <div className="grow"><div className="t">{e.place}</div></div>
            </div>
            <div className="row">
              <Users size={20} color="var(--moss)" />
              <div className="grow"><div className="t">{e.seats ? `Записано ${e.taken} из ${e.seats}` : 'Без ограничения мест'}</div></div>
            </div>
          </div>
          <div className="section-title">
            <h2>Сколько баллов</h2>
            <button type="button" onClick={() => go('scale')} style={{ border: 0, background: 'none', color: 'var(--spruce-3)', fontWeight: 500 }}>Вся шкала</button>
          </div>
          <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', padding: '14px 6px' }}>
            {data.scale.map((s) => (
              <div key={s.name} style={{ textAlign: 'center' }}>
                <div className="num" style={{ fontSize: 22, fontWeight: 600, color: 'var(--spruce)' }}>{s.points}</div>
                <div style={{ fontSize: 12, color: 'var(--moss)', marginTop: 2 }}>{s.name}</div>
              </div>
            ))}
          </div>
          <div className="section-title"><h2>О мероприятии</h2></div>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: 'var(--ink-2)' }}>{e.description}</p>
          {error && <p className="error">{error}</p>}
        </div>
        <div style={{ height: 110 }} />
      </div>
      <div style={{ padding: '14px 18px 18px', background: 'linear-gradient(transparent, var(--birch) 30%)' }}>
        {data.registered ? (
          <button className="btn ghost block" onClick={async () => { try { await api(`/api/events/${id}/signup`, { method: 'DELETE' }); await load(); onChange() } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка') } }}>Отменить запись</button>
        ) : (
          <button className="btn block" disabled={e.status !== 'open'} onClick={async () => { try { await post(`/api/events/${id}/signup`); await load(); onChange() } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка') } }}>Записаться</button>
        )}
      </div>
    </>
  )
}

function Tasks({ go }: { go: (p: string) => void }) {
  const [data, setData] = useState<{ mine: any[]; open: any[] }>({ mine: [], open: [] })
  const [tab, setTab] = useState<'mine' | 'open' | 'done'>('mine')
  const load = () => api<typeof data>('/api/tasks').then(setData)
  useEffect(() => { load() }, [])
  const mine = data.mine.filter((t) => tab === 'done' ? t.status === 'done' : t.status !== 'done')
  const stateView = (s: string) => {
    if (s === 'review') return <span className="pill review"><Clock size={13} /> На проверке</span>
    if (s === 'returned') return <span className="pill bad"><CornerUpLeft size={13} /> Нужно доработать</span>
    if (s === 'done') return <span className="pill ok"><Check size={13} strokeWidth={3} /> Принято</span>
    return <span className="pill mute">В работе</span>
  }
  return (
    <>
      <div className="topbar">
        <button type="button" className="back" onClick={() => go('home')}><ChevronLeft size={20} /></button>
        <h1>Поручения</h1>
      </div>
      <div className="pad" style={{ marginBottom: 14 }}>
        <div className="seg">
          <button type="button" className={tab === 'mine' ? 'on' : undefined} onClick={() => setTab('mine')}>Мои · {data.mine.filter((t) => t.status !== 'done').length}</button>
          <button type="button" className={tab === 'open' ? 'on' : undefined} onClick={() => setTab('open')}>Открытые · {data.open.length}</button>
          <button type="button" className={tab === 'done' ? 'on' : undefined} onClick={() => setTab('done')}>Выполненные</button>
        </div>
      </div>
      <div className="scroll pad">
        {tab !== 'open' && mine.map((t) => (
          <div className="card" key={t.id} style={{ padding: 14, marginBottom: 10 }}>
            <div style={{ display: 'flex', gap: 12 }}>
              <DirMark mark={t.mark} color={t.color} size={40} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 15, lineHeight: 1.35 }}>{t.title}</div>
                <div style={{ fontSize: 13, color: 'var(--moss)', marginTop: 4 }}>{t.short}{t.due_on ? ` · до ${String(t.due_on).slice(0, 10)}` : ''}</div>
              </div>
              <span className="stamp earn" style={{ minWidth: 46 }}>+{t.points}</span>
            </div>
            {t.comment && (
              <div className="note bad" style={{ marginTop: 12 }}>
                <CornerUpLeft size={16} />
                <span>{t.comment}</span>
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
              {stateView(t.status)}
              {(t.status === 'assigned' || t.status === 'returned') && (
                <button className="btn small" style={{ marginLeft: 'auto' }} onClick={async () => { await post(`/api/tasks/${t.id}/done`, { proof: 'Готово' }); load() }}>
                  {t.status === 'returned' ? 'Отправить снова' : 'Отметить выполненным'}
                </button>
              )}
            </div>
          </div>
        ))}
        {tab === 'open' && data.open.map((t) => (
          <div className="card row" key={t.id}>
            <DirMark mark={t.mark} color={t.color} size={40} />
            <div className="grow">
              <div className="t">{t.title}</div>
              <div className="s">{t.short} · +{t.points}</div>
            </div>
            <button className="btn small" onClick={async () => { await post(`/api/tasks/${t.id}/take`); load(); setTab('mine') }}>Взять</button>
          </div>
        ))}
        <div style={{ height: 24 }} />
      </div>
    </>
  )
}

function ClaimForm({ go }: { go: (p: string) => void }) {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [scale, setScale] = useState<{ rules: { level: string; role: string; points: number }[] } | null>(null)
  const [directionId, setDirectionId] = useState<number | ''>('')
  const [levelId, setLevelId] = useState<number | ''>('')
  const [roleId, setRoleId] = useState<number | ''>('')
  const [error, setError] = useState('')
  const [files, setFiles] = useState<File[]>([])
  useEffect(() => {
    api<Meta>('/api/meta').then((m) => { setMeta(m); setDirectionId(m.directions.find((d) => !d.college_wide)?.id ?? ''); setLevelId(m.levels[2]?.id ?? m.levels[0]?.id ?? ''); setRoleId(m.roles[1]?.id ?? m.roles[0]?.id ?? '') })
    api<typeof scale>('/api/scale').then(setScale)
  }, [])
  const suggested = useMemo(() => {
    const level = meta?.levels.find((l) => l.id === levelId)?.name
    const role = meta?.roles.find((r) => r.id === roleId)?.name
    return scale?.rules.find((r) => r.level === level && r.role === role)?.points ?? 0
  }, [meta, scale, levelId, roleId])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    try {
      const created = await post<{ id: number }>('/api/claims', {
        directionId, title: data.get('title'), happenedOn: data.get('happenedOn'), levelId, roleId,
        description: data.get('description'), link: data.get('link'),
      })
      for (const file of files) {
        const body = new FormData()
        body.append('file', file)
        await api(`/api/claims/${created.id}/files`, { method: 'POST', body })
      }
      go('claims')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка')
    }
  }
  const dir = meta?.directions.find((d) => d.id === directionId)
  return (
    <form onSubmit={submit} style={{ display: 'contents' }}>
      <div className="topbar">
        <button type="button" className="back" onClick={() => go('home')}><X size={20} /></button>
        <h1 style={{ fontSize: 19 }}>Заявка на баллы</h1>
      </div>
      <div className="scroll pad">
        <label className="field">
          <span className="l">Направление</span>
          <span className="input">
            <span className="d" style={{ width: 10, height: 10, borderRadius: '50%', background: dir?.color }} />
            <select className="grow" value={directionId} onChange={(e) => setDirectionId(Number(e.target.value))}>
              {meta?.directions.filter((d) => !d.college_wide).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <ChevronDown size={18} color="var(--moss)" />
          </span>
        </label>
        <label className="field">
          <span className="l">Что было</span>
          <span className="input"><input name="title" required placeholder="Название мероприятия" /></span>
        </label>
        <label className="field">
          <span className="l">Дата</span>
          <span className="input"><Calendar size={18} color="var(--moss)" /><input name="happenedOn" type="date" required /></span>
        </label>
        <div className="field">
          <span className="l">Уровень</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {meta?.levels.map((l) => (
              <button type="button" key={l.id} className={levelId === l.id ? 'filter on' : 'filter'} onClick={() => setLevelId(l.id)}>{l.name}</button>
            ))}
          </div>
        </div>
        <div className="field">
          <span className="l">Ваша роль</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {meta?.roles.map((r) => (
              <button type="button" key={r.id} className={roleId === r.id ? 'filter on' : 'filter'} onClick={() => setRoleId(r.id)}>{r.name}</button>
            ))}
          </div>
        </div>
        <label className="field">
          <span className="l">Описание</span>
          <span className="input" style={{ height: 'auto', padding: '12px 14px' }}><textarea name="description" rows={3} /></span>
        </label>
        <div className="field">
          <span className="l">Подтверждение</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {files.map((file) => (
              <div key={file.name} style={{ aspectRatio: '1', borderRadius: 14, background: 'var(--paper)', border: '1px solid var(--line)', display: 'grid', placeItems: 'center', color: 'var(--moss)', fontSize: 12, textAlign: 'center', padding: 8 }}>
                {file.name}
              </div>
            ))}
            <label style={{ aspectRatio: '1', borderRadius: 14, border: '1.5px dashed var(--moss-2)', display: 'grid', placeItems: 'center', color: 'var(--moss)', fontSize: 12.5, textAlign: 'center' }}>
              <span>Фото или PDF</span>
              <input type="file" accept="image/*,.pdf" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) setFiles((prev) => [...prev, file]) }} />
            </label>
          </div>
        </div>
        <label className="field">
          <span className="l">Ссылка <em>— необязательно</em></span>
          <span className="input"><input name="link" placeholder="vk.com/… или сайт конкурса" /></span>
        </label>
        {error && <p className="error">{error}</p>}
        <div style={{ height: 90 }} />
      </div>
      <div style={{ padding: '14px 18px 18px', background: 'var(--paper)', borderTop: '1px solid var(--line)', display: 'flex', alignItems: 'center', gap: 14 }}>
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--moss)' }}>По шкале</div>
          <div className="num" style={{ fontSize: 22, fontWeight: 600, color: 'var(--spruce)' }}>{suggested} баллов</div>
        </div>
        <button className="btn" style={{ flex: 1 }}>Отправить</button>
      </div>
    </form>
  )
}

function Claims({ go }: { go: (p: string) => void }) {
  const [rows, setRows] = useState<any[]>([])
  const [filter, setFilter] = useState('all')
  const load = () => api<any[]>('/api/claims').then(setRows)
  useEffect(() => { load() }, [])
  const shown = rows.filter((c) => filter === 'all' || c.status === filter)
  const pill = (s: string) => {
    if (s === 'review') return <span className="pill review"><Clock size={13} /> На проверке</span>
    if (s === 'approved') return <span className="pill ok"><Check size={13} strokeWidth={3} /> Начислено</span>
    if (s === 'returned') return <span className="pill bad"><CornerUpLeft size={13} /> Доработать</span>
    return <span className="pill mute"><X size={13} /> Отклонена</span>
  }
  return (
    <>
      <div className="topbar">
        <button type="button" className="back" onClick={() => go('home')}><ChevronLeft size={20} /></button>
        <h1>Мои заявки</h1>
      </div>
      <div className="chips" style={{ padding: '0 18px 14px' }}>
        <button type="button" className={filter === 'all' ? 'filter on' : 'filter'} onClick={() => setFilter('all')}>Все · {rows.length}</button>
        <button type="button" className={filter === 'review' ? 'filter on' : 'filter'} onClick={() => setFilter('review')}>На проверке</button>
        <button type="button" className={filter === 'returned' ? 'filter on' : 'filter'} onClick={() => setFilter('returned')}>Доработать</button>
      </div>
      <div className="scroll pad">
        {shown.map((c) => (
          <div className="card" key={c.id} style={{ padding: 14, marginBottom: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>{pill(c.status)}</div>
            <div style={{ fontWeight: 600, fontSize: 15.5, lineHeight: 1.3, margin: '10px 0 8px' }}>{c.title}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13, color: 'var(--moss)' }}>{c.short} · {c.level} · {c.role}</span>
              <span className="num" style={{ marginLeft: 'auto', fontWeight: 600 }}>+{c.awarded_points ?? c.suggested_points}</span>
            </div>
            {c.comment && <div className={c.status === 'returned' ? 'note bad' : 'note'} style={{ marginTop: 12 }}>{c.comment}</div>}
            {c.status === 'returned' && (
              <button className="btn small block" style={{ marginTop: 10 }} onClick={async () => {
                await post(`/api/claims/${c.id}/resubmit`, { title: c.title, happenedOn: String(c.happened_on).slice(0, 10), levelId: c.level_id, roleId: c.role_id, description: c.description, link: c.link || 'https://example.local/proof' })
                load()
              }}>Отправить снова</button>
            )}
          </div>
        ))}
      </div>
    </>
  )
}

function Rating({ me }: { me: Me }) {
  const [period, setPeriod] = useState('semester')
  const [scope, setScope] = useState<'all' | 'mine' | number>('all')
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => {
    const q = new URLSearchParams({ period })
    if (scope === 'mine') q.set('group', 'mine')
    if (typeof scope === 'number') q.set('directionId', String(scope))
    api<any[]>(`/api/rating?${q}`).then(setRows)
  }, [period, scope])
  const top = rows.slice(0, 3)
  const order = [top[1], top[0], top[2]].filter(Boolean)
  const heights = [74, 96, 60]
  return (
    <>
      <div className="scroll">
        <div className="board" style={{ borderRadius: '0 0 30px 30px', paddingTop: 18, paddingBottom: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h1 style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 22, margin: 0, letterSpacing: '-0.02em' }}>Рейтинг</h1>
            <span style={{ display: 'flex', gap: 4, padding: 3, borderRadius: 12, background: 'rgba(255,255,255,.1)', fontSize: 13.5, fontWeight: 500 }}>
              <button type="button" onClick={() => setPeriod('semester')} style={{ border: 0, padding: '6px 12px', borderRadius: 9, background: period === 'semester' ? 'var(--wheat)' : 'transparent', color: period === 'semester' ? 'var(--spruce-deep)' : '#d5e2da' }}>Семестр</button>
              <button type="button" onClick={() => setPeriod('year')} style={{ border: 0, padding: '6px 12px', borderRadius: 9, background: period === 'year' ? 'var(--wheat)' : 'transparent', color: period === 'year' ? 'var(--spruce-deep)' : '#d5e2da' }}>Год</button>
            </span>
          </div>
          <div className="chips" style={{ margin: '16px 0 22px' }}>
            <button type="button" className="filter" style={scope === 'all' ? { background: '#fff', color: 'var(--spruce)', border: 0 } : { background: 'rgba(255,255,255,.08)', color: '#d5e2da', border: '1px solid rgba(255,255,255,.14)' }} onClick={() => setScope('all')}>Общий</button>
            <button type="button" className="filter" style={scope === 'mine' ? { background: '#fff', color: 'var(--spruce)', border: 0 } : { background: 'rgba(255,255,255,.08)', color: '#d5e2da', border: '1px solid rgba(255,255,255,.14)' }} onClick={() => setScope('mine')}>Моя группа</button>
            {me.memberships.map((m) => (
              <button type="button" key={m.direction_id} className="filter" style={scope === m.direction_id ? { background: '#fff', color: 'var(--spruce)', border: 0 } : { background: 'rgba(255,255,255,.08)', color: '#d5e2da', border: '1px solid rgba(255,255,255,.14)' }} onClick={() => setScope(m.direction_id)}>{m.short}</button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', alignItems: 'end', gap: 8 }}>
            {order.map((r, i) => (
              <div key={r.id} style={{ textAlign: 'center' }}>
                <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.2 }}>{r.name}</div>
                <div style={{ fontSize: 12, color: '#9fb8ab', margin: '2px 0 8px' }}>{r.group}</div>
                <div style={{ height: heights[i], borderRadius: '14px 14px 0 0', background: i === 1 ? 'var(--wheat)' : 'rgba(255,255,255,.12)', color: i === 1 ? 'var(--spruce-deep)' : '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                  <span className="num" style={{ fontSize: 22, fontWeight: 700 }}>{r.points}</span>
                  <span style={{ fontSize: 12, fontWeight: 600, opacity: 0.8 }}>{r.place} место</span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="pad" style={{ paddingTop: 14 }}>
          <div className="list">
            {rows.slice(3).map((r) => (
              <div className="row" key={r.id} style={r.me ? { background: 'var(--wheat-soft)' } : undefined}>
                <span className="num" style={{ width: 26, fontWeight: 600, fontSize: 15, color: 'var(--moss)' }}>{r.place}</span>
                <div className="grow">
                  <div className="t">{r.name}{r.me && <span style={{ color: '#8a6508' }}> · это вы</span>}</div>
                  <div className="s">{r.group}{r.directions ? ` · ${r.directions}` : ''}</div>
                </div>
                <span className="num" style={{ fontWeight: 600, fontSize: 16 }}>{r.points}</span>
              </div>
            ))}
          </div>
          <div style={{ height: 20 }} />
        </div>
      </div>
    </>
  )
}

function glyph(name: string): ReactNode {
  if (name.includes('печат')) return <Printer size={40} strokeWidth={1.5} />
  if (name.includes('Значок')) return <Award size={40} strokeWidth={1.5} />
  if (name.includes('Блокнот')) return <NotebookPen size={40} strokeWidth={1.5} />
  if (name.includes('кружка')) return <Coffee size={40} strokeWidth={1.5} />
  return <Shirt size={40} strokeWidth={1.5} />
}

function Shop({ me, go, onChange }: { me: Me; go: (p: string) => void; onChange: () => void }) {
  const [items, setItems] = useState<any[]>([])
  const [pick, setPick] = useState<any>(null)
  const [size, setSize] = useState('M')
  const [error, setError] = useState('')
  const load = () => api<{ items: any[]; wallet: number }>('/api/shop').then((d) => setItems(d.items))
  useEffect(() => { load() }, [me.wallet])
  return (
    <>
      <div className="topbar">
        <h1>Магазин</h1>
        <button type="button" className="icon-btn" onClick={() => go('orders')}><Package size={20} /></button>
      </div>
      <div className="scroll pad">
        <div className="board" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '16px 18px' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13.5, color: '#b9cec3' }}>В кошельке</div>
            <div className="num" style={{ fontSize: 34, fontWeight: 600, color: 'var(--wheat)', lineHeight: 1.1 }}>{me.wallet}</div>
          </div>
          <div style={{ fontSize: 13, color: '#d5e2da', lineHeight: 1.4, maxWidth: 170 }}>Покупки не уменьшают ваш рейтинг — только кошелёк</div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
          {items.map((it, i) => {
            const out = it.stock === 0
            const short = it.price - me.wallet
            return (
              <button type="button" key={it.id} className="card" style={{ padding: 10, opacity: out ? 0.62 : 1, textAlign: 'left' }} onClick={() => { setPick(it); setError('') }}>
                <div style={{ height: 112, borderRadius: 12, background: hues[i % hues.length], display: 'grid', placeItems: 'center', color: 'var(--ink-2)' }}>{glyph(it.name)}</div>
                <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.3, margin: '10px 2px 6px', minHeight: 36 }}>{it.name}</div>
                <div style={{ padding: '0 2px' }}>
                  <span className="num" style={{ fontWeight: 600, fontSize: 17, color: 'var(--spruce)' }}>{it.price}</span>
                  <div style={{ fontSize: 12, marginTop: 2, color: out || short > 0 ? 'var(--rowan)' : 'var(--moss)' }}>
                    {it.used && it.limit_count === 1 ? 'Уже взяли в семестре' : out ? 'Нет в наличии' : short > 0 ? `Не хватает ${short}` : it.stock == null ? 'Без ограничения' : `Осталось ${it.stock}`}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
        <div style={{ height: 20 }} />
      </div>
      {pick && (
        <>
          <button type="button" className="sheet-dim" onClick={() => setPick(null)} aria-label="Закрыть" />
          <div className="sheet">
            <div className="grab" />
            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <div style={{ width: 84, height: 84, borderRadius: 16, background: '#efe4f4', display: 'grid', placeItems: 'center' }}>{glyph(pick.name)}</div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 18 }}>{pick.name}</div>
                <div style={{ fontSize: 13.5, color: 'var(--moss)', marginTop: 4 }}>{pick.description}</div>
              </div>
            </div>
            {pick.needs_size && (
              <>
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink-2)', margin: '18px 0 8px' }}>Размер</div>
                <div className="sizes">
                  {['S', 'M', 'L', 'XL'].map((s) => (
                    <button type="button" key={s} className={size === s ? 'on' : undefined} onClick={() => setSize(s)} style={{ borderRadius: 12 }}>{s}</button>
                  ))}
                </div>
              </>
            )}
            <div className="list" style={{ marginTop: 16 }}>
              <div className="row"><Info size={18} color="var(--moss)" /><div className="grow s" style={{ marginTop: 0 }}>Выдача в каб. 214 после уведомления «Готово к выдаче»</div></div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14.5, margin: '16px 2px 14px' }}>
              <span style={{ color: 'var(--moss)' }}>После обмена в кошельке</span>
              <b className="num">{me.wallet - pick.price}</b>
            </div>
            {error && <p className="error">{error}</p>}
            <button className="btn wheat block" disabled={pick.stock === 0 || me.wallet < pick.price} onClick={async () => {
              try {
                await post('/api/orders', { itemId: pick.id, size: pick.needs_size ? size : '' })
                setPick(null); onChange(); load()
              } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка') }
            }}>Обменять {pick.price} баллов</button>
          </div>
        </>
      )}
    </>
  )
}

function Orders({ go, onChange }: { go: (p: string) => void; onChange: () => void }) {
  const [rows, setRows] = useState<any[]>([])
  const load = () => api<any[]>('/api/orders').then(setRows)
  useEffect(() => { load() }, [])
  const st = (s: string) => {
    if (s === 'placed') return <span className="pill review"><Clock size={13} /> Собираем</span>
    if (s === 'ready') return <span className="pill info">Готов к выдаче</span>
    if (s === 'issued') return <span className="pill ok"><Check size={13} strokeWidth={3} /> Выдан</span>
    return <span className="pill mute">Отменён</span>
  }
  return (
    <>
      <div className="topbar">
        <button type="button" className="back" onClick={() => go('profile')}><ChevronLeft size={20} /></button>
        <h1>Мои заказы</h1>
      </div>
      <div className="scroll pad">
        {rows.map((o) => (
          <div className="card" key={o.id} style={{ padding: 14, marginBottom: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              {st(o.status)}
              <span style={{ fontSize: 12.5, color: 'var(--moss)' }}>№ {o.id}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10 }}>
              <div style={{ flex: 1, fontWeight: 600, fontSize: 15 }}>{o.name}{o.size ? ` · ${o.size}` : ''}</div>
              <span className="stamp spend">−{o.price}</span>
            </div>
            {o.status === 'placed' && (
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <div style={{ flex: 1, fontSize: 13, color: 'var(--moss)', lineHeight: 1.4 }}>Пока заказ не собран, его можно отменить — баллы вернутся в кошелёк</div>
                <button className="btn small danger" onClick={async () => { await post(`/api/orders/${o.id}/cancel`); load(); onChange() }}>Отменить</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  )
}

function Profile({ me, go, onChange }: { me: Me; go: (p: string) => void; onChange: () => void }) {
  const menu: [ReactNode, string, string, string?][] = [
    [<History size={20} />, 'История операций', 'ledger', `${me.activities} начислений`],
    [<Package size={20} />, 'Мои заказы', 'orders'],
    [<ScrollText size={20} />, 'Как заработать баллы', 'scale'],
    [<Bell size={20} />, 'Уведомления', 'notices', me.unread ? String(me.unread) : undefined],
  ]
  return (
    <>
      <div className="topbar">
        <button type="button" className="back" onClick={() => go('home')}><ChevronLeft size={20} /></button>
        <h1>Профиль</h1>
      </div>
      <div className="scroll pad">
        <div className="card" style={{ padding: 16, display: 'flex', gap: 14, alignItems: 'center' }}>
          <Avatar name={`${me.profile?.first_name} ${me.profile?.last_name}`} size={60} />
          <div>
            <div style={{ fontWeight: 600, fontSize: 18 }}>{me.profile?.last_name} {me.profile?.first_name} {me.profile?.middle_name}</div>
            <div style={{ fontSize: 13.5, color: 'var(--moss)', marginTop: 3 }}>{me.profile?.group_code} · {me.profile?.specialty} · {me.profile?.course} курс</div>
            <span className="pill ok" style={{ marginTop: 8 }}><CircleCheck size={13} /> Подтверждена колледжем</span>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 10 }}>
          {[[me.rating, 'за семестр'], [me.year, 'за год'], [me.wallet, 'в кошельке']].map(([v, l]) => (
            <div key={String(l)} className="card" style={{ padding: '12px 10px', textAlign: 'center' }}>
              <div className="num" style={{ fontSize: 22, fontWeight: 600, color: 'var(--spruce)' }}>{v}</div>
              <div style={{ fontSize: 12.5, color: 'var(--moss)' }}>{l}</div>
            </div>
          ))}
        </div>
        <div className="section-title"><h2>Мои направления</h2></div>
        <div className="card" style={{ padding: 14, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {me.memberships.map((m) => m.status === 'pending'
            ? <span key={m.direction_id} className="chip" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}><Clock size={12} /> {m.short} — ждёт</span>
            : <DirChip key={m.direction_id} short={m.short} color={m.color} />)}
        </div>
        <div className="list" style={{ marginTop: 16 }}>
          {menu.map(([icon, t, page, s]) => (
            <button type="button" className="row" key={t} style={{ width: '100%', border: 0, background: 'transparent', textAlign: 'left' }} onClick={() => go(page)}>
              <span style={{ color: 'var(--moss)' }}>{icon}</span>
              <div className="grow t">{t}</div>
              {s && <span style={{ fontSize: 13, color: 'var(--moss)' }}>{s}</span>}
            </button>
          ))}
        </div>
        <button type="button" className="row" style={{ color: 'var(--rowan)', marginTop: 6, fontWeight: 500, border: 0, background: 'transparent', width: '100%' }} onClick={async () => { await post('/api/auth/logout'); onChange() }}>
          <LogOut size={20} /> Выйти
        </button>
        <div style={{ height: 30 }} />
      </div>
    </>
  )
}

function Ledger({ go }: { go: (p: string) => void }) {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => { api<any[]>('/api/ledger').then(setRows) }, [])
  return (
    <>
      <div className="topbar">
        <button type="button" className="back" onClick={() => go('profile')}><ChevronLeft size={20} /></button>
        <h1>История</h1>
      </div>
      <div className="scroll pad">
        <div className="list">
          {rows.map((e) => (
            <div className="row" key={e.id}>
              <Stamp kind={e.kind} rating={e.rating_delta} wallet={e.wallet_delta} />
              <div className="grow">
                <div className="t">{e.title}</div>
                <div className="s">{e.reason || e.kind}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

function Scale({ go }: { go: (p: string) => void }) {
  const [data, setData] = useState<{ rules: any[]; special: any[] } | null>(null)
  useEffect(() => { api<typeof data>('/api/scale').then(setData) }, [])
  const levels = [...new Set(data?.rules.map((r) => r.level) ?? [])]
  return (
    <>
      <div className="topbar">
        <button type="button" className="back" onClick={() => go('home')}><ChevronLeft size={20} /></button>
        <h1>Как заработать</h1>
      </div>
      <div className="scroll pad">
        <div className="list">
          {levels.map((level) => (
            <div className="row" key={level}>
              <div className="grow">
                <div className="t">{level}</div>
                <div className="s">{data?.rules.filter((r) => r.level === level).map((r) => `${r.role} ${r.points}`).join(' · ')}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="section-title"><h2>Особые правила</h2></div>
        <div className="list">
          {data?.special.map((s) => (
            <div className="row" key={s.name}><div className="grow t">{s.short}: {s.name}</div><span className="stamp special">+{s.points}</span></div>
          ))}
        </div>
      </div>
    </>
  )
}

function Notices({ go, onChange }: { go: (p: string) => void; onChange: () => void }) {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => { api<any[]>('/api/notifications').then(setRows); post('/api/notifications/read').then(onChange) }, [])
  return (
    <>
      <div className="topbar">
        <button type="button" className="back" onClick={() => go('home')}><ChevronLeft size={20} /></button>
        <h1>Уведомления</h1>
      </div>
      <div className="scroll pad">
        <div className="list">{rows.map((n) => <div className="row" key={n.id}>{n.text}</div>)}</div>
      </div>
    </>
  )
}
