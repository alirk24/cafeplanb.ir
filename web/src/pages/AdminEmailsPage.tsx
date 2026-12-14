import { useCallback, useEffect, useState } from 'react'
import { adminFetchEmailTemplates, adminSaveEmailTemplate, adminSendTestEmail, type EmailTemplate } from '../api'

/** What each placeholder becomes in an email. */
const PLACEHOLDER_LABEL: Record<string, string> = {
  toName: 'نام گیرنده',
  fromName: 'نام فرستنده',
  projectTitle: 'نام پروژه',
  skill: 'مهارت',
}

/** Where test emails go unless the staff type another address; remembered on this device. */
const TEST_ADDRESS_KEY = 'planb_admin_test_email'

function readTestAddress() {
  try {
    return localStorage.getItem(TEST_ADDRESS_KEY) || ''
  } catch {
    return ''
  }
}

/**
 * Staff: the Social Club emails' texts. Each email's subject and text can be changed (an empty field goes back
 * to the original), and a test email with sample names shows how it reads. Placeholders in double braces are
 * filled for each member; `{{#skill}}…{{/skill}}` keeps what is inside only when there is a skill.
 */
export default function AdminEmailsPage() {
  const [templates, setTemplates] = useState<EmailTemplate[]>([])
  const [enabled, setEnabled] = useState(true)
  const [smsEnabled, setSmsEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await adminFetchEmailTemplates()
      setTemplates(data.templates)
      setEnabled(data.enabled)
      setSmsEnabled(data.smsEnabled)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری ایمیل‌ها ناموفق بود')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  if (loading) return <p className="empty">در حال بارگذاری…</p>

  return (
    <div className="campaigns-page">
      {!enabled && (
        <p className="error-text">ایمیل روی این سرور تنظیم نشده؛ متن‌ها ذخیره می‌شوند ولی ایمیلی فرستاده نمی‌شود.</p>
      )}
      {!smsEnabled && (
        <p className="email-editor-note">
          سرویس پیامک هنوز تنظیم نشده؛ متن پیامک‌ها ذخیره می‌شوند و از وقتی کلید سرویس روی سرور گذاشته شود فرستاده
          می‌شوند.
        </p>
      )}
      {error && <p className="error-text">{error}</p>}
      {templates.map((t) => (
        <EmailEditor
          key={t.kind}
          template={t}
          onSaved={(next) => {
            setTemplates(next.templates)
            setEnabled(next.enabled)
            setSmsEnabled(next.smsEnabled)
          }}
        />
      ))}
    </div>
  )
}

function EmailEditor({
  template,
  onSaved,
}: {
  template: EmailTemplate
  onSaved: (next: { templates: EmailTemplate[]; enabled: boolean; smsEnabled: boolean }) => void
}) {
  const [subject, setSubject] = useState(template.subject)
  const [text, setText] = useState(template.text)
  const [sms, setSms] = useState(template.sms)
  const [testTo, setTestTo] = useState(readTestAddress)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const changed = subject !== template.subject || text !== template.text || sms !== template.sms
  const isOriginal =
    template.subject === template.original.subject &&
    template.text === template.original.text &&
    template.sms === template.original.sms

  async function run(action: () => Promise<string>) {
    setBusy(true)
    setNote(null)
    try {
      setNote({ ok: true, text: await action() })
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : 'ناموفق بود' })
    } finally {
      setBusy(false)
    }
  }

  const save = (next: { subject: string; text: string; sms: string }, done: string) =>
    run(async () => {
      const saved = await adminSaveEmailTemplate(template.kind, next)
      onSaved(saved)
      const mine = saved.templates.find((t) => t.kind === template.kind)
      if (mine) {
        setSubject(mine.subject)
        setText(mine.text)
        setSms(mine.sms)
      }
      return done
    })

  return (
    <section className="campaign-form email-editor">
      <h2>{template.label}</h2>
      <p className="email-editor-help">
        {template.placeholders.map((p) => (
          <code key={p} dir="ltr" title={PLACEHOLDER_LABEL[p]}>
            {`{{${p}}}`}
          </code>
        ))}
        <span>{template.placeholders.map((p) => PLACEHOLDER_LABEL[p]).join('، ')}</span>
      </p>
      <label>
        <span>موضوع</span>
        <input className="skill-input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} />
      </label>
      <label>
        <span>متن</span>
        <textarea className="skill-input email-editor-text" value={text} onChange={(e) => setText(e.target.value)} rows={5} maxLength={2000} />
      </label>
      <label>
        {/* Each 70 Persian characters is one message, and each one costs: the count shows how many it takes. */}
        <span>
          متن پیامک ({sms.length.toLocaleString('fa-IR')} حرف، {Math.max(1, Math.ceil(sms.length / 70)).toLocaleString('fa-IR')}{' '}
          پیامک)
        </span>
        <textarea className="skill-input email-editor-text email-editor-sms" value={sms} onChange={(e) => setSms(e.target.value)} rows={2} maxLength={140} />
      </label>
      <div className="proposal-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !changed}
          onClick={() => save({ subject, text, sms }, 'ذخیره شد')}
        >
          ذخیره
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy || isOriginal}
          onClick={() => save({ subject: '', text: '', sms: '' }, 'به متن اصلی برگشت')}
        >
          بازگرداندن متن اصلی
        </button>
      </div>
      <div className="email-editor-test">
        <input
          className="skill-input"
          type="email"
          dir="ltr"
          placeholder="نشانی برای ایمیل آزمایشی"
          value={testTo}
          onChange={(e) => setTestTo(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy || !testTo.trim() || changed}
          title={changed ? 'اول تغییرها را ذخیره کن' : undefined}
          onClick={() =>
            run(async () => {
              await adminSendTestEmail(template.kind, testTo.trim())
              try {
                localStorage.setItem(TEST_ADDRESS_KEY, testTo.trim())
              } catch {
                // Not remembered on this device; the test email still went.
              }
              return `ایمیل آزمایشی به ${testTo.trim()} فرستاده شد`
            })
          }
        >
          ایمیل آزمایشی
        </button>
      </div>
      {changed && <p className="email-editor-note">ایمیل آزمایشی متن ذخیره‌شده را می‌فرستد؛ اول ذخیره کن.</p>}
      {note && <p className={note.ok ? 'compose-feedback' : 'error-text'}>{note.text}</p>}
    </section>
  )
}
