import type { Order } from '../types'
import { formatPrice } from '../utils'

/**
 * An order's price (product owner, 2026-11-24): a discounted order shows what it cost before the discount, struck
 * through, and then what is paid. Used on the customer's own order cards and on the staff's.
 */
export default function OrderPrice({ order }: { order: Pick<Order, 'total' | 'subtotal' | 'discountAmount'> }) {
  const was = order.discountAmount && order.subtotal && order.subtotal > order.total ? order.subtotal : null
  return (
    <>
      {was !== null && (
        <s className="price-was" aria-label={`قیمت اصلی ${formatPrice(was)}`}>
          {formatPrice(was)}
        </s>
      )}
      {formatPrice(order.total)}
    </>
  )
}
