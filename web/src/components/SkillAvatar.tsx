import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { fetchAvatarUrl } from '../api'
import type { SkillAvatarData } from '../types'

/** The photo's address once fetched; null until then, or when it cannot be (the icon shows instead). */
function usePhotoUrl(id: string | undefined) {
  const [state, setState] = useState<{ id: string; url: string } | null>(null)
  useEffect(() => {
    if (!id) return
    let live = true
    fetchAvatarUrl(id).then(
      (url) => live && setState({ id, url }),
      () => {},
    )
    return () => {
      live = false
    }
  }, [id])
  return id && state?.id === id ? state.url : null
}

const ICONS: Record<string, ReactNode> = {
  /* A plain head and shoulders, for a member who has not picked a skill yet. */
  person: (
    <path
      d="M12 12a4 4 0 100-8 4 4 0 000 8zM5 20a7 7 0 0114 0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  /* The computer you can play against (server/bot.js): a robot's head. */
  robot: (
    <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="8" width="14" height="11" rx="3" />
      <path d="M12 8V5M9.5 13h.01M14.5 13h.01M9.5 16.5h5M3 12.5v2M21 12.5v2" />
      <circle cx="12" cy="4" r="1" />
    </g>
  ),
  code: (
    <path
      d="M9 8L5 12l4 4M15 8l4 4-4 4M13 5l-2 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  design: (
    <path
      d="M12 4l7 7-8 8H5v-6l7-9zM5 19h14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  photo: (
    <>
      <rect x="4" y="7" width="16" height="12" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="13" r="3" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M8 7l1.5-2h5L16 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  music: (
    <path
      d="M9 18V6l10-2v12M9 18a3 3 0 11-6 0 3 3 0 016 0zm10-2a3 3 0 11-6 0 3 3 0 016 0z"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  write: (
    <path
      d="M5 19h14M7 15l8.5-8.5a2 2 0 012.8 2.8L10 18H7v-3z"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  marketing: (
    <path
      d="M4 12v4h3l5 3V5L7 8H4v4zm13-1a4 4 0 010 6M15 9a7 7 0 010 10"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  teach: (
    <path
      d="M4 19V7l8-3 8 3v12M4 10l8 3 8-3M12 13v8"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  cook: (
    <path
      d="M8 9V6a4 4 0 018 0v3M6 9h12v3a6 6 0 01-12 0V9zm3 9h6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  lang: (
    <path
      d="M5 8h8M9 8c0 6-4 10-4 10m4-10c0 6 4 10 4 10M13 5l6 14M15.5 12h4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  biz: (
    <path
      d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2M4 7h16v12a2 2 0 01-2 2H6a2 2 0 01-2-2V7zm4 5h8"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
}

type Props = {
  avatar?: SkillAvatarData | null
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

export default function SkillAvatar({ avatar, size = 'md', className = '' }: Props) {
  const color = avatar?.color || '#1a2744'
  const accent = avatar?.accent || '#f4f0e6'
  const seed = avatar?.seed || 0
  // The server only draws an avatar from a member's skill, so without a skill there is none: show a plain
  // person then, never another skill's icon.
  const icon = (avatar?.icon && ICONS[avatar.icon]) || ICONS.person
  // A member's own photo, when they chose one: it covers the icon once it has loaded (product owner, 2026-11-21).
  const photo = usePhotoUrl(avatar?.photo)

  return (
    <div
      className={`skill-avatar skill-avatar-${size} ${className}`.trim()}
      style={{
        background: `linear-gradient(${135 + (seed % 40)}deg, ${color} 0%, ${color} 55%, ${accent} 140%)`,
        color: accent,
      }}
      aria-hidden
    >
      {photo ? (
        <img className="skill-avatar-photo" src={photo} alt="" draggable={false} />
      ) : (
        <svg viewBox="0 0 24 24" className="skill-avatar-icon">
          {icon}
        </svg>
      )}
    </div>
  )
}
