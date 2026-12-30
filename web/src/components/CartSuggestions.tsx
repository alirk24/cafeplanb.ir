import { useEffect, useRef, useState } from 'react'
import { cartSuggestions, menuPhotoUrl, noteSuggestion, type CartChoice } from '../api'
import type { CartItem, MenuItem } from '../types'
import { formatPrice } from '../utils'
import CafeIcon from './CafeIcon'
import './Recommendations.css'

const dismissalKey = 'planb.pairings.dismissed'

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

export default function CartSuggestions({ cart, menu, onAdd, disabled }: {
  cart: CartItem[]
  menu: MenuItem[]
  onAdd: (item: MenuItem, token: string) => void
  disabled: boolean
}) {
  const [hidden, setHidden] = useState(() => {
    try { return sessionStorage.getItem(dismissalKey) === '1' } catch { return false }
  })
  const [choices, setChoices] = useState<CartChoice[]>([])
  useEffect(() => {
    if (hidden) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      cartSuggestions(cart.map(({ id, qty }) => ({ id, qty })), controller.signal)
        .then(answer => setChoices(answer.choices))
        .catch(() => {})
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [cart, hidden])
  const available = choices.flatMap(choice => {
    const item = menu.find(product => product.id === choice.target)
    return item && item.left !== 0 && !cart.some(line => line.id === item.id) ? [{ item, choice }] : []
  })
  if (hidden || !available.length) return null
  return (
    <section className="pair-strip" aria-label="پیشنهاد پلن بی">
      <header>
        <strong>کنارش چی می‌چسبه؟</strong>
        <button type="button" onClick={() => {
          setHidden(true)
          try { sessionStorage.setItem(dismissalKey, '1') } catch { /* Keep the local dismissal. */ }
        }}>فعلاً نه</button>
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
