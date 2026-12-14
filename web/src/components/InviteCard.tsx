import { useState } from 'react'
import type { User } from '../types'

const count = (n: number) => n.toLocaleString('fa-IR')

/**
 * The member's own invite code on their profile (product owner, 2026-11-24), to give to friends: whoever signs up
 * with it earns the member the invite's XP. Shows the code with a copy button and how many have signed up with it.
 */
export default function InviteCard({ user }: { user: User }) {
  const [copied, setCopied] = useState(false)
  if (!user.inviteCode) return null
  const code = user.inviteCode

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard (an old browser, or not allowed): the code is on screen to copy by hand.
    }
  }

  return (
    <section className="invite-card" aria-labelledby="invite-card-title">
      {/* The member's XP is on the level card just above. */}
      <div className="invite-card-head">
        <h3 id="invite-card-title">کد دعوت تو</h3>
      </div>
      <div className="invite-card-code">
        <bdi dir="ltr">{code}</bdi>
        <button type="button" className="btn btn-ghost btn-sm" onClick={copy}>
          {copied ? 'کپی شد' : 'کپی'}
        </button>
      </div>
      <p>
        دوستت موقع ثبت‌نام این کد را بزند تا امتیاز دعوت بگیری.
        {user.inviteCount ? ` تا حالا ${count(user.inviteCount)} نفر با کد تو ثبت‌نام کرده‌اند.` : ''}
      </p>
    </section>
  )
}
