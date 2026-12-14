import type { BotLevel, SkillAvatarData } from './types'

/**
 * The computer's three levels (product owner, 2026-11-25; server/bot.js says what each one does), in the order
 * the games page offers them, with what each is called. A member with none chosen plays medium.
 */
export const BOT_LEVELS: { level: BotLevel; label: string }[] = [
  { level: 'easy', label: 'آسان' },
  { level: 'medium', label: 'متوسط' },
  { level: 'hard', label: 'سخت' },
]

export const botLevelLabel = (level: BotLevel | undefined) =>
  BOT_LEVELS.find((l) => l.level === (level ?? 'medium'))?.label ?? 'متوسط'

/** The computer's picture, wherever it is shown as someone to play with. */
export const COMPUTER_AVATAR: SkillAvatarData = { icon: 'robot', color: '#e85a2a', accent: '#fffaf0', seed: 0, initial: '' }
