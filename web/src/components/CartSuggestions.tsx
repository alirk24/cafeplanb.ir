import { useEffect, useRef, useState } from 'react'
import { cartSuggestions, menuPhotoUrl, noteSuggestion, type CartChoice } from '../api'
import type { CartItem, MenuItem } from '../types'
import { formatPrice } from '../utils'
import CafeIcon from './CafeIcon'
import './Recommendations.css'

const dismissalKey = 'planb.pairings.dismissed'
const expiryKey = 'planb.pairings.hiddenUntil'
let memoryExpiry = 0

function readExpiry(minutes: number) {
  try {
    // Earlier clients wrote a session-only flag even for visits now governed by a timer.
    if (minutes === 0 && sessionStorage.getItem(dismissalKey) === '1') return Infinity
    if (minutes > 0) sessionStorage.removeItem(dismissalKey)
    const expiry = Number(localStorage.getItem(expiryKey))
    if (Number.isFinite(expiry) && expiry > Date.now()) return expiry
  } catch { /* Storage may be disabled in this browser. */ }
  return memoryExpiry > Date.now() ? memoryExpiry : 0
}

function Choice({ choice, item, disabled, add }: {
  choice: CartChoice
  item: MenuItem
  disabled: boolean
  add: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const element = button.current
    if (!element || !window.IntersectionObserver) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.intersectionRatio >= 0.5) {
        noteSuggestion(choice.token, 'shown')
        observer.disconnect()
      }
    }, { threshold: 0.5 })
    observer.observe(element)
    return () => observer.disconnect()
  }, [choice.token])

  return (
    <button ref={button} type="button" className="pair-choice" disabled={disabled} onClick={add}>
      {item.photo ? <img src={menuPhotoUrl(item.photo)} alt="" /> : <CafeIcon name="cup" />}
      <span><strong>{item.name}</strong><small>{formatPrice(item.price)}</small></span>
      <b>＋ افزودن</b>
      {choice.message && <small>{choice.message}</small>}
    </button>
  )
}

export default function CartSuggestions({ cart, menu, onAdd, disabled, discountCode }: {
  discountCode?: string
  cart: CartItem[]
  menu: MenuItem[]
  onAdd: (item: MenuItem, token: string) => void
  disabled: boolean
}) {
  const [expiry, setExpiry] = useState(0)
  const [minutes, setMinutes] = useState<number | null>(null)
  const [choices, setChoices] = useState<CartChoice[]>([])

  function dismiss() {
    if (minutes === null) return
    const until = minutes === 0 ? Infinity : Date.now() + minutes * 60_000
    try {
      if (minutes === 0) sessionStorage.setItem(dismissalKey, '1')
      else localStorage.setItem(expiryKey, String(until))
    } catch {
      memoryExpiry = until
    }
    setExpiry(until)
  }

  useEffect(() => {
    if (minutes === null) return
    const refresh = () => setExpiry(readExpiry(minutes))
    const timer = expiry > 0 && Number.isFinite(expiry)
      ? window.setTimeout(refresh, Math.max(0, expiry - Date.now()))
      : undefined
    window.addEventListener('storage', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('storage', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [expiry, minutes])

  useEffect(() => {
    if (expiry) {
      setChoices([])
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      cartSuggestions(cart.map(({ id, qty }) => ({ id, qty })), controller.signal, discountCode)
        .then(answer => {
          if (controller.signal.aborted) return
          const duration = answer.dismissalMinutes ?? 15
          const until = readExpiry(duration)
          setMinutes(duration)
          setExpiry(until)
          setChoices(until ? [] : answer.choices)
        })
        .catch(() => {})
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [cart, expiry, discountCode])
  const available = choices.flatMap(choice => {
    const item = menu.find(product => product.id === choice.target)
    return item && item.left !== 0 && !cart.some(line => line.id === item.id) ? [{ item, choice }] : []
  })
  if (expiry || !available.length) return null
  return (
    <section className="pair-strip" aria-label="پیشنهاد پلن بی">
      <header>
        <strong>کنارش چی می‌چسبه؟</strong>
        <button type="button" onClick={dismiss}>فعلاً نه</button>
      </header>
      <div>
        {available.map(({ choice, item }) => (
          <Choice key={choice.token} choice={choice} item={item} disabled={disabled} add={() => {
            noteSuggestion(choice.token, 'added')
            onAdd(item, choice.token)
          }} />
        ))}
      </div>
    </section>
  )
}
