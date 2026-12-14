import type { GameKind } from './types'

/**
 * The chat's games, in the order the games page and the chat's games menu list them: a name, and one line for
 * the games page's card.
 */
export const GAMES: { kind: GameKind; name: string; blurb: string }[] = [
  { kind: 'doz', name: 'دوز', blurb: 'سه در یک خط، سریع و کلاسیک' },
  { kind: 'connect4', name: 'چهار در یک ردیف', blurb: 'مهره بینداز، چهارتا را ردیف کن' },
  { kind: 'rps', name: 'سنگ، کاغذ، قیچی', blurb: 'سه دور؛ هر که دوتا ببرد' },
  { kind: 'dots', name: 'نقطه‌ها و خانه‌ها', blurb: 'خط بکش و خانه ببند' },
  { kind: 'ladders', name: 'مارپله', blurb: 'تاس بنداز، از نردبان بالا برو' },
  { kind: 'sumo', name: 'سومو', blurb: 'زنده؛ حریف را از سکو بینداز' },
  { kind: 'soccer', name: 'فوتبال', blurb: 'مهره‌ها را شوت کن؛ دو گل بزن' },
  { kind: 'pool', name: 'بیلیارد', blurb: 'هشت‌توپ؛ توپ‌هایت را بینداز، آخر سیاه را' },
  { kind: 'battle', name: 'نبرد برج‌ها', blurb: 'زنده؛ از برجت تک‌تیر بزن، نگذار به برجت برسند' },
  { kind: 'tanks', name: 'تانک‌ها', blurb: 'نوبتی؛ زاویه و قدرت را تنظیم کن و بزن' },
  { kind: 'backgammon', name: 'تخته نرد', blurb: 'تاس بریز، مهره‌ها را به خانه ببر و بیرون بکش' },
  { kind: 'chess', name: 'شطرنج', blurb: 'شاه حریف را مات کن' },
  { kind: 'checkers', name: 'چکرز', blurb: 'از روی مهره‌های حریف بپر و همه را بزن' },
  { kind: 'siege', name: 'تیرکمون', blurb: 'نوبتی؛ کش تیرکمون را بکش و تاج قلعهٔ حریف را بینداز' },
]

export const isGameKind = (value: unknown): value is GameKind => GAMES.some((g) => g.kind === value)
