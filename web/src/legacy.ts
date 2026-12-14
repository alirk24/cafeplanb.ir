/**
 * What older phones' browsers lack and the app uses (2026-11-25), added only where missing. Loaded first (main.tsx).
 *
 * - The canvas's rounded rectangle (`roundRect`): Safari before 16 (iPhones left on iOS 15, the 6s and 7 among
 *   them) and Chrome before 99 have none. The games draw their boards with it; without it the first drawing threw
 *   and the whole page went blank (seen opening football and billiards in a browser without it).
 * - An array's `at` and `findLast`: Safari before 15.4. Used by the chat (the newest message read) and the games.
 */

type Radius = number | DOMPointInit

if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function roundRect(
    this: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radii: Radius | Radius[] = 0,
  ) {
    // The corners in the standard's order (top left, top right, bottom right, bottom left), from one to four given.
    const list = (Array.isArray(radii) ? radii : [radii]).map((r) => (typeof r === 'number' ? r : (r.x ?? 0)))
    const [tl, tr, br, bl] =
      list.length === 1 ? [list[0], list[0], list[0], list[0]]
      : list.length === 2 ? [list[0], list[1], list[0], list[1]]
      : list.length === 3 ? [list[0], list[1], list[2], list[1]]
      : [list[0], list[1], list[2], list[3]]
    // No corner rounder than half the side it is on, as the standard scales them down.
    const most = Math.min(Math.abs(w), Math.abs(h)) / 2
    const r = (v: number) => Math.max(0, Math.min(most, v || 0))
    this.moveTo(x + r(tl), y)
    this.arcTo(x + w, y, x + w, y + h, r(tr))
    this.arcTo(x + w, y + h, x, y + h, r(br))
    this.arcTo(x, y + h, x, y, r(bl))
    this.arcTo(x, y, x + w, y, r(tl))
    this.closePath()
  }
}

if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, 'at', {
    configurable: true,
    writable: true,
    value: function at<T>(this: T[], index: number) {
      const i = Math.trunc(index) || 0
      return this[i < 0 ? this.length + i : i]
    },
  })
}

if (!Array.prototype.findLast) {
  Object.defineProperty(Array.prototype, 'findLast', {
    configurable: true,
    writable: true,
    value: function findLast<T>(this: T[], test: (value: T, index: number, list: T[]) => unknown) {
      for (let i = this.length - 1; i >= 0; i -= 1) if (test(this[i], i, this)) return this[i]
      return undefined
    },
  })
}

export {}
