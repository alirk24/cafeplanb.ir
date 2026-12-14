import { useEffect, useMemo, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { fetchAccounting, updateSeatCount } from '../api'
import { seatUrl } from '../utils'

export default function QrPage() {
  const [seatCount, setSeatCount] = useState(20)
  const [draft, setDraft] = useState('20')
  const [origin, setOrigin] = useState('')
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const saved = localStorage.getItem('planb_public_origin')
    setOrigin(saved || window.location.origin)
    fetchAccounting()
      .then((d) => {
        setSeatCount(d.seatCount)
        setDraft(String(d.seatCount))
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'خطا'))
  }, [])

  const seats = useMemo(
    () => Array.from({ length: seatCount }, (_, i) => i + 1),
    [seatCount],
  )

  async function saveCount() {
    const n = Number(draft)
    try {
      const res = await updateSeatCount(n)
      setSeatCount(res.seatCount)
      setMsg(`تعداد صندلی‌ها: ${res.seatCount}`)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره نشد')
    }
  }

  return (
    <div>
      <div className="toolbar no-print">
        <label>
          تعداد صندلی{' '}
          <input
            type="number"
            min={1}
            max={200}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            style={{ width: '5rem' }}
          />
        </label>
        <button className="btn btn-navy btn-sm" type="button" onClick={saveCount}>
          ذخیره
        </button>
        <button className="btn btn-primary btn-sm" type="button" onClick={() => window.print()}>
          چاپ کیوآرها
        </button>
      </div>
      <div className="toolbar toolbar-origin no-print">
        <label style={{ flex: 1, minWidth: '220px' }}>
          آدرس عمومی (برای موبایل){' '}
          <input
            type="url"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
            placeholder="http://192.168.1.10:5173"
            style={{ width: '100%', marginTop: '0.35rem' }}
          />
        </label>
        <button
          className="btn btn-ghost btn-sm"
          type="button"
          onClick={() => {
            localStorage.setItem('planb_public_origin', origin.replace(/\/$/, ''))
            setMsg('آدرس QR ذخیره شد')
          }}
        >
          ذخیره آدرس
        </button>
      </div>
      {msg && <p style={{ color: 'var(--navy-muted)' }}>{msg}</p>}
      {error && <p className="error-text">{error}</p>}
      <p className="no-print" style={{ color: 'var(--navy-muted)', fontSize: '0.9rem' }}>
        هر کیوآر لینک منو را با شماره همان صندلی باز می‌کند.
      </p>

      <div className="qr-grid">
        {seats.map((seat) => {
          const url = seatUrl(seat, origin || 'http://localhost:5173')
          return (
            <div key={seat} className="qr-tile">
              <QRCodeSVG
                value={url}
                size={128}
                bgColor="#FFFFFF"
                fgColor="#1A2744"
                level="M"
                includeMargin={false}
              />
              <h4>صندلی {seat}</h4>
              <p>Plan B</p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
