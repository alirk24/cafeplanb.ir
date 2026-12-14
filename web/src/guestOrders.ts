import { claimGuestOrders, getUserToken } from './api'

/**
 * Orders placed on this device without an account. The server gives each one a secret when it is placed; the
 * pairs are kept here, on the device, and are what let the cart show those orders with their status and change
 * one until the staff accept it. A signed-in member's orders are on their profile instead.
 */
export type GuestOrderRef = { id: string; token: string }

const KEY = 'planb_guest_orders'
/** The server answers for at most this many at once; older ones fall off the list. */
const KEEP = 30

export function readGuestOrderRefs(): GuestOrderRef[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(parsed)
      ? parsed.filter((r) => r && typeof r.id === 'string' && typeof r.token === 'string')
      : []
  } catch {
    // Unreadable, or storage is blocked: the same as having placed no orders here.
    return []
  }
}

/** Remembers a newly placed order, newest first. */
export function rememberGuestOrder(ref: GuestOrderRef) {
  const refs = [ref, ...readGuestOrderRefs().filter((r) => r.id !== ref.id)].slice(0, KEEP)
  try {
    localStorage.setItem(KEY, JSON.stringify(refs))
  } catch {
    // Storage is full or blocked: the order is placed, it just cannot be shown here later.
  }
}

/** Fired on `window` after guest orders moved to the signed-in account, so open pages re-read their orders. */
export const ORDERS_CLAIMED_EVENT = 'planb:orders-claimed'

/**
 * Someone who ordered as a guest and then signs in on this device gets those orders on their account. Called
 * when the app opens and whenever the signed-in member changes; does nothing without both a member and orders.
 */
export async function adoptGuestOrders() {
  const refs = readGuestOrderRefs()
  if (!getUserToken() || refs.length === 0) return
  try {
    await claimGuestOrders(refs.map((r) => r.token))
    // They are member orders now: the secrets are spent, and the list starts again for the next guest.
    localStorage.removeItem(KEY)
    window.dispatchEvent(new Event(ORDERS_CLAIMED_EVENT))
  } catch {
    // Not signed in after all, or offline: the orders stay as they are and the next start tries again.
  }
}
