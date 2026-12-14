import { useEffect, useState } from 'react'
import { UPDATE_EVENT, applyUpdate, availableUpdate, watchForUpdates } from '../appVersion'
import './UpdateBanner.css'

/**
 * Tells the person, once a release has gone live, that this page is an older version and offers a reload.
 * "بعداً" hides it until an even newer version comes out; nothing reloads without the person asking, so an
 * order or a message being typed is never lost.
 */
export default function UpdateBanner() {
  const [version, setVersion] = useState<string | null>(() => availableUpdate()?.version ?? null)
  const [dismissed, setDismissed] = useState<string | null>(null)

  useEffect(() => {
    const onUpdate = (e: Event) => setVersion((e as CustomEvent<string>).detail)
    window.addEventListener(UPDATE_EVENT, onUpdate)
    const stop = watchForUpdates()
    return () => {
      window.removeEventListener(UPDATE_EVENT, onUpdate)
      stop()
    }
  }, [])

  if (!version || dismissed === version) return null
  return (
    <div className="update-banner" role="status" aria-live="polite">
      <span className="update-banner-text">نسخهٔ جدید Plan B ({version}) آماده است.</span>
      <button type="button" className="update-banner-go" onClick={applyUpdate}>
        به‌روزرسانی
      </button>
      <button type="button" className="update-banner-later" onClick={() => setDismissed(version)}>
        بعداً
      </button>
    </div>
  )
}
