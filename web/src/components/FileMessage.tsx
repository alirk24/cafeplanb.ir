import { useState } from 'react'
import { fetchMediaUrl } from '../api'
import type { ChatFile } from '../types'

/** "2.4 MB", "820 KB" in Persian digits. */
export function formatSize(bytes: number) {
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.max(1, Math.round(kb)).toLocaleString('fa-IR')} کیلوبایت`
  return `${(Math.round((kb / 1024) * 10) / 10).toLocaleString('fa-IR')} مگابایت`
}

/**
 * A document in its bubble: a file mark with its extension, its name and size. A tap saves it (on a phone, the
 * system's preview or share sheet opens it). The file is fetched with my token, as photos are.
 */
export function FileMessage({ file }: { file: ChatFile }) {
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle')

  async function open() {
    if (state === 'loading') return
    setState('loading')
    try {
      const url = await fetchMediaUrl(file.id)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      document.body.appendChild(link)
      link.click()
      link.remove()
      setState('idle')
    } catch {
      setState('error')
    }
  }

  return (
    <button
      type="button"
      className="file-message"
      onClick={(e) => {
        // The bubble's own tap likes it; a tap here opens the file.
        e.stopPropagation()
        open()
      }}
      aria-label={`فایل ${file.name}، ${formatSize(file.size)}؛ برای دریافت بزن`}
    >
      <span className="file-mark" aria-hidden>
        {state === 'loading' ? <span className="voice-spinner" /> : <small>{file.ext.toUpperCase().slice(0, 4)}</small>}
      </span>
      <span className="file-info">
        <strong dir="auto">{file.name}</strong>
        <span>{state === 'error' ? 'دریافت نشد؛ دوباره بزن' : formatSize(file.size)}</span>
      </span>
    </button>
  )
}
