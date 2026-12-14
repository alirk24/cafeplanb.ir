import { usePresence } from '../realtime'
import type { SkillAvatarData } from '../types'
import SkillAvatar from './SkillAvatar'

type Props = {
  userId: string
  avatar: SkillAvatarData | null
  size?: 'sm' | 'md' | 'lg'
}

/** A member's avatar with a green dot while they are online. */
export default function PresenceAvatar({ userId, avatar, size }: Props) {
  const { online } = usePresence(userId)
  return (
    <span className="presence-avatar">
      <SkillAvatar avatar={avatar} size={size} />
      {online && <span className="presence-dot" role="img" aria-label="آنلاین" />}
    </span>
  )
}
