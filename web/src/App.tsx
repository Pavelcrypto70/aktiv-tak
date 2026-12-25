import { Check, Eye, Lock, Mail } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api, post } from './api'
import { StaffApp } from './staff'
import { StudentApp, type Me, type Meta } from './student'

export default function App() {
  const [me, setMe] = useState<Me | null>(null)
  const [ready, setReady] = useState(false)

  async function refresh() {
    try {
      setMe(await api<Me>('/api/me'))
    } catch {
      setMe(null)
    } finally {
      setReady(true)
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const token = params.get('confirm')
    const reset = params.get('reset')
    if (token) post('/api/auth/confirm', { token }).finally(refresh)
    else if (reset) setReady(true)
    else refresh()
  }, [])

  if (!ready) return <div className="live-auth"><div className="screen dark" style={{ display: 'grid', placeItems: 'center', color: '#fff' }}>Загрузка…</div></div>
  const reset = new URLSearchParams(location.search).get('reset')
  if (!me && reset) return <Reset token={reset} onDone={() => { history.replaceState(null, '', import.meta.env.BASE_URL); refresh() }} />
  if (!me) return <Auth onDone={refresh} />
  const staff = me.user.roles.includes('admin') || me.user.roles.includes('moderator')
  if (staff && !me.user.roles.includes('student')) return <StaffApp me={me} onLogout={refresh} />
  if (me.user.status !== 'active') return <Pending me={me} onLogout={refresh} />
  return <StudentApp me={me} onChange={refresh} />
}

function Auth({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login')
  const [meta, setMeta] = useState<Meta | null>(null)
  const [email, setEmail] = useState('anna@tak.local')
  const [password, setPassword] = useState('Tak-student-2026')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [hint, setHint] = useState('')
  useEffect(() => { api<Meta>('/api/meta').then(setMeta).catch(() => {}) }, [])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    const data = new FormData(e.currentTarget)
    try {
      if (mode === 'login') {
        await post('/api/auth/login', { email, password })
        onDone()
      } else if (mode === 'forgot') {
        const res = await post<{ resetToken?: string }>('/api/auth/forgot', { email })
        setHint(res.resetToken ? `Ссылка для сброса: /?reset=${res.resetToken}` : 'Если почта есть в системе, ссылка создана.')
      } else {
        const res = await post<{ confirmToken: string }>('/api/auth/register', {
          email: data.get('email'),
          password: data.get('password'),
          lastName: data.get('lastName'),
          firstName: data.get('firstName'),
          middleName: data.get('middleName'),
          birthDate: data.get('birthDate'),
          phone: data.get('phone'),
          groupId: Number(data.get('groupId')),
          consent: data.get('consent') === 'on',
          parentConsent: data.get('parentConsent') === 'on',
          directionIds: data.getAll('directionIds').map(Number),
        })
        setHint(`Почту нужно подтвердить. Откройте /?confirm=${res.confirmToken}`)
        setMode('login')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка')
    }
  }

  if (mode === 'login' || mode === 'forgot') {
    return (
      <div className="live-auth">
        <form className="screen dark" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="scroll" style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '36px 26px 0', flex: 1 }}>
              <div className="brand-mark" style={{ width: 56, height: 56, borderRadius: 18, fontSize: 17 }}>ТАК</div>
              <h1 style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 40, lineHeight: 1.02, letterSpacing: '-0.04em', margin: '28px 0 14px' }}>Актив<br />ТАК</h1>
              <p style={{ margin: 0, color: '#b9cec3', fontSize: 16, lineHeight: 1.5, maxWidth: 290 }}>Баллы за активность в Томском аграрном колледже: мероприятия, рейтинг и поощрения.</p>
            </div>
            <div style={{ background: 'var(--birch)', color: 'var(--ink)', borderRadius: '30px 30px 0 0', padding: '26px 20px 28px' }}>
              <label className="field">
                <span className="l">Почта</span>
                <span className="input focus"><Mail size={18} color="var(--moss)" /><input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required /></span>
              </label>
              {mode === 'login' && (
                <label className="field">
                  <span className="l">Пароль</span>
                  <span className="input"><Lock size={18} color="var(--moss)" /><input value={password} onChange={(e) => setPassword(e.target.value)} type={show ? 'text' : 'password'} required /><button type="button" onClick={() => setShow(!show)} style={{ border: 0, background: 'none' }}><Eye size={18} color="var(--moss)" /></button></span>
                </label>
              )}
              <div style={{ textAlign: 'right', margin: '-4px 0 18px' }}>
                <button type="button" onClick={() => setMode(mode === 'forgot' ? 'login' : 'forgot')} style={{ border: 0, background: 'none', fontSize: 14, fontWeight: 500, color: 'var(--spruce-3)' }}>{mode === 'forgot' ? 'Ко входу' : 'Забыли пароль?'}</button>
              </div>
              {error && <p className="error">{error}</p>}
              {hint && <p className="hint">{hint}</p>}
              <button className="btn block">{mode === 'forgot' ? 'Получить ссылку' : 'Войти'}</button>
              <p style={{ textAlign: 'center', margin: '18px 0 0', fontSize: 14.5, color: 'var(--moss)' }}>
                Впервые здесь? <button type="button" onClick={() => setMode('register')} style={{ border: 0, background: 'none', fontWeight: 700, color: 'var(--spruce)' }}>Зарегистрироваться</button>
              </p>
              <div className="demo">
                {[
                  ['Анна', 'anna@tak.local', 'Tak-student-2026'],
                  ['Админ', 'admin@tak.local', 'Tak-admin-2026'],
                  ['Медиа', 'laptev@tak.local', 'Tak-curator-2026'],
                  ['Ждёт', 'liza@tak.local', 'Tak-student-2026'],
                ].map(([label, mail, pass]) => (
                  <button key={mail} type="button" onClick={() => { setEmail(mail); setPassword(pass); setMode('login') }}>{label}</button>
                ))}
              </div>
            </div>
          </div>
        </form>
      </div>
    )
  }

  return (
    <div className="live-student">
      <form className="screen" onSubmit={submit}>
        <div className="topbar">
          <button type="button" className="back" onClick={() => setMode('login')}>←</button>
          <h1 style={{ fontSize: 19 }}>Регистрация</h1>
        </div>
        <div className="scroll pad">
          <label className="field"><span className="l">Фамилия</span><span className="input"><input name="lastName" required /></span></label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label className="field"><span className="l">Имя</span><span className="input"><input name="firstName" required /></span></label>
            <label className="field"><span className="l">Отчество</span><span className="input"><input name="middleName" /></span></label>
          </div>
          <label className="field"><span className="l">Группа</span><span className="input"><select name="groupId">{meta?.groups.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}</select></span></label>
          <label className="field"><span className="l">Дата рождения</span><span className="input"><input name="birthDate" type="date" required /></span></label>
          <label className="field"><span className="l">Телефон <em>— необязательно</em></span><span className="input"><input name="phone" /></span></label>
          <label className="field"><span className="l">Почта</span><span className="input"><input name="email" type="email" required /></span></label>
          <label className="field"><span className="l">Пароль</span><span className="input"><input name="password" type="password" required minLength={8} /></span></label>
          <div className="field">
            <span className="l">Направления</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {meta?.directions.filter((d) => !d.college_wide).map((d) => (
                <label key={d.id} className="filter"><input type="checkbox" name="directionIds" value={d.id} /> {d.short}</label>
              ))}
            </div>
          </div>
          <label style={{ display: 'flex', gap: 10, fontSize: 14, marginBottom: 10 }}><input type="checkbox" name="consent" required /> Согласен на обработку персональных данных</label>
          <label style={{ display: 'flex', gap: 10, fontSize: 14, marginBottom: 16 }}><input type="checkbox" name="parentConsent" /> Есть согласие родителя, если нет 18 лет</label>
          {error && <p className="error">{error}</p>}
          {hint && <p className="hint">{hint}</p>}
          <button className="btn block">Зарегистрироваться</button>
          <div style={{ height: 20 }} />
        </div>
      </form>
    </div>
  )
}

function Reset({ token, onDone }: { token: string; onDone: () => void }) {
  const [error, setError] = useState('')
  return (
    <div className="live-auth">
      <form className="screen" style={{ background: 'var(--birch)', padding: 24 }} onSubmit={async (e) => {
        e.preventDefault()
        const password = String(new FormData(e.currentTarget).get('password'))
        try { await post('/api/auth/reset', { token, password }); onDone() } catch (err) { setError(err instanceof Error ? err.message : 'Ошибка') }
      }}>
        <h1>Новый пароль</h1>
        <label className="field"><span className="l">Пароль</span><span className="input"><input name="password" type="password" required minLength={8} /></span></label>
        {error && <p className="error">{error}</p>}
        <button className="btn block">Сохранить</button>
      </form>
    </div>
  )
}

function Pending({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const rejected = me.user.status === 'rejected'
  const steps = [
    { t: 'Почта подтверждена', s: 'Можно ждать решения колледжа', state: 'done' },
    { t: rejected ? 'Регистрацию отклонили' : 'Проверка колледжем', s: rejected ? 'Обратитесь в учебную часть' : 'Сверяем, что вы студент колледжа. Обычно 1–2 рабочих дня', state: 'now' },
    { t: 'Доступ ко всем разделам', s: 'Запись на мероприятия, заявки, рейтинг и магазин', state: 'next' },
  ]
  return (
    <div className="live-student">
      <div className="screen">
        <div className="scroll pad" style={{ paddingTop: 30 }}>
          <div style={{ width: 118, height: 118, borderRadius: '50%', border: '3px dashed var(--wheat)', display: 'grid', placeItems: 'center', margin: '0 auto 24px', rotate: '-8deg' }}>
            <span style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 14, textAlign: 'center', lineHeight: 1.15, color: '#8a6508' }}>{rejected ? <>ОТКЛО<br />НЕНО</> : <>НА<br />ПРОВЕРКЕ</>}</span>
          </div>
          <h1 style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 24, letterSpacing: '-0.02em', textAlign: 'center', margin: '0 0 10px' }}>{rejected ? 'Заявку отклонили' : 'Заявка отправлена'}</h1>
          <p style={{ textAlign: 'center', color: 'var(--moss)', lineHeight: 1.5, margin: '0 10px 28px', fontSize: 15 }}>Как только колледж подтвердит регистрацию, откроются все разделы.</p>
          <div className="card" style={{ padding: '18px 16px' }}>
            {steps.map((st, i) => (
              <div key={st.t} style={{ display: 'flex', gap: 14 }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <span style={{ width: 26, height: 26, borderRadius: '50%', display: 'grid', placeItems: 'center', background: st.state === 'done' ? 'var(--leaf)' : st.state === 'now' ? 'var(--wheat)' : 'var(--line)', color: st.state === 'done' ? '#fff' : 'var(--spruce-deep)', fontSize: 13, fontWeight: 700 }}>
                    {st.state === 'done' ? <Check size={15} strokeWidth={3} /> : i + 1}
                  </span>
                  {i < steps.length - 1 && <span style={{ width: 2, flex: 1, background: 'var(--line)', margin: '4px 0' }} />}
                </div>
                <div style={{ paddingBottom: i < steps.length - 1 ? 18 : 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 15 }}>{st.t}</div>
                  <div style={{ fontSize: 13.5, color: 'var(--moss)', marginTop: 3 }}>{st.s}</div>
                </div>
              </div>
            ))}
          </div>
          <button className="btn ghost block" style={{ marginTop: 16 }} onClick={async () => { await post('/api/auth/logout'); onLogout() }}>Выйти</button>
        </div>
      </div>
    </div>
  )
}
