// First, before anything draws: what older phones' browsers lack (legacy.ts).
import './legacy'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

// Routes live after `#` (product owner, 2026-11-24): `/#/social`, not `/social`. Addresses made before then
// (bookmarks, links already sent, a page added to the home screen) still open the same page: a path is moved
// behind `#` before the router starts, with its query, which belongs to the route (`/fun?game=doz`). The menu's
// seat QR (`/?seat=5`) has no path, so its `?seat=` stays in the address, where the menu reads it.
{
  const { pathname, search, hash } = window.location
  if (pathname !== '/' && !hash.startsWith('#/')) {
    window.history.replaceState(window.history.state, '', `/#${pathname}${search}${hash}`)
  }
}

// Things fixed to the bottom of the screen (the bottom bar, the menu's round button, a chat's message box) get
// a little extra room under them everywhere except in Safari on an iPhone or iPad. There the browser's own
// floating toolbar already keeps them off the edge; in every other browser (Android, and Chrome and the others
// on iOS, which name themselves CriOS, FxiOS, EdgiOS, OPiOS) they touched the bottom of the screen.
// Only the layout reads this (see index.css).
const ua = navigator.userAgent
const iosSafari = /iPhone|iPad|iPod/.test(ua) && /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua)
if (!iosSafari) document.documentElement.classList.add('lift-bottom')

// On an iPhone, a page added to the home screen and a page inside an app's own browser (Telegram, Instagram) run
// to the very bottom of the screen, under the home indicator, with no browser toolbar below them. There the
// bottom bar and the menu's round button stand on the safe-area inset instead (index.css). These pages are told
// apart by display-mode, or by an iOS user agent without the "Safari/" token (apps' web views leave it out).
const standalone =
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true
const iosWebView = /iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua)
if (standalone || iosWebView) document.documentElement.classList.add('edge-to-edge')

// The app does not zoom in or out (product owner, 2026-11-20). The viewport tag and `touch-action` (index.css)
// cover most browsers; Safari on iOS lets people pinch anyway and reports it as a gesture, which is cancelled
// here. A trackpad pinch on a computer arrives as a scroll with Ctrl held, and is cancelled too. Listeners
// that cancel must not be passive.
const stopZoom = (event: Event) => event.preventDefault()
for (const name of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(name, stopZoom, { passive: false })
}
document.addEventListener(
  'touchmove',
  (event) => {
    // Two or more fingers moving is a pinch; one finger is a scroll and is left alone.
    if (event.touches.length > 1) event.preventDefault()
  },
  { passive: false },
)
document.addEventListener(
  'wheel',
  (event) => {
    if (event.ctrlKey) event.preventDefault()
  },
  { passive: false },
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
