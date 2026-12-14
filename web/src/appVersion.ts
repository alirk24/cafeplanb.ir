// Which version of the app this page is, and whether the server now runs a newer one.
//
// Every API answer carries the server's build (X-App-Build). When it differs from the build this page was made
// from, the page is an old copy (opened before a release, or kept by the browser): UPDATE_EVENT is fired and the
// banner offers a reload. The server is also asked directly when the page comes back to the foreground and every
// few minutes, so a page left open still learns about a release without making any request.

declare const __APP_VERSION__: string
declare const __APP_BUILD__: string

export const APP_VERSION = __APP_VERSION__
export const APP_BUILD = __APP_BUILD__

/** Fired on `window` the first time a newer build is seen; `detail` is that build's version (e.g. "1.2.0"). */
export const UPDATE_EVENT = 'planb:update-available'

const CHECK_EVERY_MS = 10 * 60 * 1000

let newer: { version: string; build: string } | null = null

/** The newer version the server runs, or null while this page is current. */
export function availableUpdate() {
  return newer
}

/** Called with the build an API answer carried. Development builds never compare (the dev server has none). */
export function noteServerBuild(build: string | null, version?: string | null) {
  if (import.meta.env.DEV || !build || build === APP_BUILD) return
  if (newer?.build === build) return
  newer = { build, version: version || build.split('+')[0] }
  window.dispatchEvent(new CustomEvent(UPDATE_EVENT, { detail: newer.version }))
}

async function checkNow() {
  try {
    const res = await fetch('/api/version', { cache: 'no-store' })
    if (!res.ok) return
    const data = (await res.json()) as { version?: string; build?: string }
    noteServerBuild(data.build || null, data.version || null)
  } catch {
    // Offline or the server is restarting: the next check, or the next API answer, will tell.
  }
}

/** Starts the background checks; returns a function that stops them. */
export function watchForUpdates() {
  if (import.meta.env.DEV) return () => undefined
  const onVisible = () => {
    if (document.visibilityState === 'visible') void checkNow()
  }
  document.addEventListener('visibilitychange', onVisible)
  const timer = window.setInterval(checkNow, CHECK_EVERY_MS)
  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    window.clearInterval(timer)
  }
}

/** Loads the newest version of the page (index.html is served uncached, so a reload is enough). */
export function applyUpdate() {
  window.location.reload()
}
