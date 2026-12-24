import type { ReactNode } from 'react'
import { CalendarDays, House, Plus, ShoppingBag, Trophy } from 'lucide-react'

const avatarTones = ['#2c6b56', '#8a6a52', '#5563c9', '#c25a2a', '#1c7891', '#8b4fc4', '#5a7330', '#b0457a']

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const parts = name.trim().split(/\s+/)
  const initials = parts.length >= 2 ? `${parts[0][0] ?? ''}${parts[1][0] ?? ''}` : (parts[0] ?? '?').slice(0, 2)
  const tone = avatarTones[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % avatarTones.length]
  return (
    <span className="avatar" style={{ width: size, height: size, background: tone, fontSize: size * 0.36 }}>
      {initials}
    </span>
  )
}

export function DirChip({ short, color }: { short: string; color: string }) {
  return (
    <span className="chip" style={{ background: `${color}17`, color }}>
      <span className="d" style={{ background: color }} />
      {short}
    </span>
  )
}

export function DirMark({ mark, color, size = 40 }: { mark: string; color: string; size?: number }) {
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.32,
        background: color,
        fontFamily: 'var(--display)',
        fontSize: size * (mark.length > 2 ? 0.24 : 0.32),
        letterSpacing: '-0.03em',
      }}
    >
      {mark}
    </span>
  )
}

export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '—')

export function Stamp({ kind, rating, wallet }: { kind: string; rating: number; wallet: number }) {
  if (kind === 'purchase' || kind === 'refund') return <span className="stamp spend">{signed(wallet)}</span>
  if (kind === 'reversal') return <span className="stamp rev">{signed(rating)}</span>
  if (kind === 'special') return <span className="stamp special">{signed(rating)}</span>
  return <span className="stamp earn">{signed(rating)}</span>
}

export const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}

export const points = (n: number) => `${n} ${plural(Math.abs(n), 'балл', 'балла', 'баллов')}`

const months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

export function dateParts(value: string) {
  const d = new Date(value)
  return { day: String(d.getDate()), month: months[d.getMonth()] ?? '', time: d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) }
}

export function TabBar({ on, go }: { on: string; go: (page: string) => void }) {
  const item = (id: string, label: string, icon: ReactNode) => (
    <button type="button" className={on === id ? 'on' : undefined} onClick={() => go(id)}>
      {icon}
      {label}
    </button>
  )
  return (
    <nav className="tabbar">
      {item('home', 'Главная', <House size={22} />)}
      {item('events', 'События', <CalendarDays size={22} />)}
      <button type="button" onClick={() => go('claim')} aria-label="Заявка на баллы">
        <span className="plus">
          <Plus size={26} strokeWidth={2.4} />
        </span>
      </button>
      {item('rating', 'Рейтинг', <Trophy size={22} />)}
      {item('shop', 'Магазин', <ShoppingBag size={22} />)}
    </nav>
  )
}
