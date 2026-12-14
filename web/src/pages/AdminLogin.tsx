import { useState, type FormEvent } from 'react'
import { adminLogin, setAdminToken, type AdminSession } from '../api'
import { latinInput } from '../latinKeys'
import { BackButton } from '../components/RoundButton'

/**
 * The staff sign-in. It is the members' sign-up page in every way (the top row with its back button, the form
 * in the middle of the screen, the same fields and button), with the café's "PLAN B" lettering, as on the
 * menu, at the top of the form.
 */
export default function AdminLogin({ onSuccess }: { onSuccess: (session: AdminSession) => void }) {
  // Each staff member signs in with their own account (2026-11-22); the café's owner is "owner".
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    // An email here is a member's account (the phone's saved password for this site often fills it in): the panel
    // takes a staff username.
    if (username.includes('@')) {
      setError('اینجا با نام کاربری کارمندی وارد شوید (مثلاً owner)، نه با ایمیل حساب عضویت')
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await adminLogin(username.trim(), password)
      setAdminToken(res.token)
      onSuccess({ staff: res.staff, permissions: res.permissions })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود ناموفق')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="skills-page auth-page">
      <header className="auth-head">
        <span className="auth-head-spacer" aria-hidden />
        <h1>ورود به پنل کافه</h1>
        <BackButton label="بازگشت به منو" to="/" />
      </header>
      <div className="app-shell">
        <form className="auth-card" onSubmit={onSubmit}>
          <picture className="auth-mark">
            <source srcSet="/plan-b-dark.png" media="(prefers-color-scheme: dark)" />
            <img src="/plan-b-light.png" alt="پلن بی" />
          </picture>
          <input
            className="skill-input latin-field"
            placeholder="نام کاربری کارمندی (مثلاً owner)"
            value={username}
            onChange={latinInput(setUsername)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            dir="ltr"
            autoFocus
            required
          />
          <div className="password-field latin">
            <input
              className="skill-input latin-field"
              dir="ltr"
              type={showPassword ? 'text' : 'password'}
              placeholder="رمز"
              value={password}
              onChange={latinInput(setPassword)}
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
            >
              {showPassword ? 'مخفی' : 'نمایش'}
            </button>
          </div>
          {error && <p className="error-text">{error}</p>}
          <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: '100%' }}>
            {loading ? 'لطفاً صبر کنید…' : 'ورود'}
          </button>
        </form>
      </div>
    </div>
  )
}
