/**
 * Membership levels by XP (product owner, 2026-11-24, from the café club's "سطوح عضویت"): each level starts at a
 * number of points and has its own badge (public/badges/tier-N.webp). A member is at the highest level their XP
 * has reached; nothing is stored, so a member's badge follows their XP as it grows.
 */
export type Tier = { level: number; name: string; min: number; badge: string }

export const TIERS: Tier[] = [
  { name: 'رفیق تازه', min: 0 },
  { name: 'تازه وارد', min: 100 },
  { name: 'پاتوق‌دار', min: 250 },
  { name: 'شکارچی', min: 500 },
  { name: 'قهوه‌باز', min: 900 },
  { name: 'استاد', min: 1400 },
  { name: 'سامورایی چای', min: 2100 },
  { name: 'پروکافی', min: 3000 },
  { name: 'لجندر', min: 4500 },
].map((t, i) => ({ ...t, level: i + 1, badge: `/badges/tier-${i + 1}.webp` }))

/** The level `xp` has reached (the first for none), and the next one with how far it is (null at the top). */
export function tierOf(xp: number | undefined) {
  const points = Math.max(0, Math.floor(Number(xp) || 0))
  const index = TIERS.reduce((at, t, i) => (points >= t.min ? i : at), 0)
  const tier = TIERS[index]
  const next = TIERS[index + 1] ?? null
  return {
    tier,
    next,
    /** Points still needed for the next level. */
    toNext: next ? next.min - points : 0,
    /** How far through this level, from 0 to 1 (1 at the top level). */
    progress: next ? (points - tier.min) / (next.min - tier.min) : 1,
  }
}
