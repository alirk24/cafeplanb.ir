export type Department = 'bar' | 'kitchen'

export type MenuItem = {
  id: string
  category: string
  name: string
  price: number
  desc: string
  department?: Department
  /** The item's photo: its file id (shown from menuPhotoUrl), or null for none. */
  photo?: string | null
  /**
   * How many more can be ordered now, from the store's stock less what open orders hold, already capped at the
   * per-order limit; null when the item takes nothing from the store. Only on the customer menu.
   */
  left?: number | null
}

export type CartItem = MenuItem & { qty: number }

export type OrderItem = {
  id: string
  department?: Department
  name: string
  price: number
  qty: number
  lineTotal: number
}

/** A promotion the staff set up: a code customers type at checkout and what it takes off. */
export type Campaign = {
  id: string
  title: string
  code: string
  /** A percentage of the order, or a fixed amount in toman. */
  type: 'percent' | 'amount'
  value: number
  /** How many orders may use the code; null for no cap. */
  maxUses: number | null
  /** Orders that have used it (cancelled ones do not count). */
  usedCount: number
  createdAt: string
}

/** A code checked against a cart: what it is and what it takes off that cart. */
export type AppliedDiscount = {
  code: string
  title: string
  type: 'percent' | 'amount'
  value: number
  amount: number
}

export type OrderStatus = 'new' | 'preparing' | 'ready' | 'done' | 'cancelled'

export type PaymentType = 'pos' | 'cash' | 'card' | 'unpaid'

export type Order = {
  id: string
  splitTicket?: boolean
  tickets?: Partial<Record<Department, { status: OrderStatus }>>
  seat: number | null
  items: OrderItem[]
  note: string
  subtotal?: number
  /** What was taken off the order, if a discount applied. */
  discountAmount?: number
  /** The campaign code the order was placed with, and that campaign's name. */
  discountCode?: string
  campaignTitle?: string
  /** That campaign's terms as they were when the order was placed: a percentage, or a fixed amount. */
  discountType?: 'percent' | 'amount'
  discountValue?: number
  /** Only on orders from before 2026-11-19, when registering a skill gave a percentage off. */
  discountPercent?: number
  total: number
  profileId?: string | null
  skillName?: string | null
  userId?: string | null
  /** For staff: the member who ordered, or the name a guest gave; null only for older anonymous guest orders. */
  customerName?: string | null
  /** The name a guest gave with an order placed without an account. */
  guestName?: string
  /** A note the staff added in the admin panel, separate from the customer's note. */
  adminNote?: string
  /** How the customer paid: pos (default), cash (????), or card (???? ?? ????). */
  paymentType?: PaymentType
  paymentTypeDefaulted?: boolean
  /** A guest's own order: whether they can still change it (the staff have not accepted it yet). */
  editable?: boolean
  /** When the order was last changed, if it was, and by whom: the customer (unset) or the staff. */
  editedAt?: string
  editedBy?: 'staff'
  /** Set when the discount was given by the staff rather than by a campaign code. */
  discountBy?: 'staff'
  /** Placed by the staff from the panel (at the counter, by phone), and by whom (2026-11-25). */
  placedBy?: 'staff'
  placedByName?: string
  /** Set on an order its own customer deleted before the staff accepted it. */
  cancelledBy?: 'customer'
  status: OrderStatus
  rating?: number | null
  review?: string | null
  reviewedAt?: string | null
  deliveredAt?: string
  createdAt: string
  updatedAt: string
}

export type SkillQuestion = {
  id: string
  label: string
}

export type SkillAvatarData = {
  icon: string
  color: string
  accent: string
  seed: number
  initial: string
  /** The member's own photo (its id), shown instead of the icon; the icon and colours stay as its fallback. */
  photo?: string
}

export type Skill = {
  id: string
  name: string
  avatar?: Omit<SkillAvatarData, 'seed' | 'initial'>
  questions: SkillQuestion[]
}

export type SkillProfile = {
  id: string
  userId?: string
  name: string
  contact: string
  skillId: string
  skillName: string
  avatar?: SkillAvatarData
  answers: Record<string, string>
  profileComplete?: boolean
  approved?: boolean
  createdAt: string
  lastLoginAt?: string | null
}

/** The signed-in member's own skills, for the skills page's filters. */
export type ProfileAccess = {
  skillId: string | null
  skillName: string | null
  skillIds?: string[]
  skillNames?: string[]
}

export type UserSkillSummary = {
  id: string
  skillId: string
  skillName: string
  profileComplete: boolean
}

export type User = {
  id: string
  name: string
  contact: string
  avatar?: SkillAvatarData | null
  /** They chose a profile photo (it is in `avatar.photo`). */
  hasPhoto?: boolean
  profileComplete?: boolean
  skillId?: string | null
  skillName?: string | null
  skills?: UserSkillSummary[]
  createdAt: string
  lastLoginAt?: string | null
  /** Social Club text messages, for members who signed up with a mobile number; on unless turned off. */
  smsNotifications?: boolean
  /** The member's own invite code, their XP, and how many signed up with the code (only ever their own). */
  inviteCode?: string | null
  xp?: number
  inviteCount?: number
  /** How hard the computer plays against them, as they chose on the games page. */
  botLevel?: BotLevel
  /** Their best time in the balance game, in milliseconds (0: not played yet). */
  balanceBest?: number
  /** Their best in each one-player game (0: not played yet): balance in ms, tightrope in cm, holes in levels. */
  soloBest?: Record<SoloGameKind, number>
}

export type SoloGameKind = 'balance' | 'tightrope' | 'holes' | 'sniper'

export type BotLevel = 'easy' | 'medium' | 'hard'

export type CollabProposal = {
  id: string
  fromUserId: string
  fromName: string
  fromContact: string
  fromSkillName?: string | null
  fromAvatar?: SkillAvatarData | null
  toUserId: string
  toProfileId: string
  toName: string
  toSkillName?: string | null
  message: string
  meetAt?: string | null
  status: 'new' | 'read' | 'accepted' | 'declined'
  createdAt: string
  updatedAt?: string
}

export type SocialPeer = {
  id: string
  name: string
  avatar?: SkillAvatarData | null
  skillName?: string | null
  /** As of when the server answered; live changes come over the socket. */
  online?: boolean
  lastSeenAt?: string | null
  /** The computer to play against (server/bot.js): its chat is only the game board. */
  bot?: boolean
}

export type SocialCardKind = 'collab_proposal' | 'project_invite' | 'join_request'

export type SocialCard = {
  kind: SocialCardKind
  refId: string
  projectId?: string
  title: string
  message?: string
  meetAt?: string | null
  status?: string
  updatedAt?: string
}

export type DozCell = 'X' | 'O' | null

export type DozGame = {
  /** Doz games carry no kind: they are told from the other game by its absence. */
  kind?: undefined
  id: string
  status: 'pending' | 'active' | 'declined' | 'finished'
  challengerId: string
  opponentId: string
  board: DozCell[]
  turnUserId: string | null
  winner: 'X' | 'O' | 'draw' | null
}

/** One roll of the die in snakes and ladders, as the server made it. */
export type LaddersRoll = {
  userId: string
  value: number
  from: number
  /** Where the roll alone took the piece (the same as `from` when it would have passed the last square). */
  landed: number
  /** Where it ended up, after any ladder or snake on that square. */
  to: number
  via: 'ladder' | 'snake' | null
  at: string
}

export type LaddersGame = {
  kind: 'ladders'
  id: string
  status: 'active' | 'finished'
  challengerId: string
  opponentId: string
  /** user id -> square, 1 to 100; 0 is off the board, before the first roll. */
  positions: Record<string, number>
  turnUserId: string | null
  lastRoll: LaddersRoll | null
  /** The user id of whoever reached the last square. */
  winner: string | null
}

/** What the newer games share (server/games.js): the starter moves first; winner is a user id or 'draw'. */
type TwoPlayerGame = {
  id: string
  status: 'active' | 'finished'
  challengerId: string
  opponentId: string
  turnUserId: string | null
  winner: string | null
}

/** Four in a row: 7 columns x 6 rows, row 0 at the top; each cell holds the id of whose disc it is. */
export type Connect4Game = TwoPlayerGame & {
  kind: 'connect4'
  board: (string | null)[]
  lastMove: { row: number; col: number; userId: string } | null
}

export type RpsChoice = 'rock' | 'paper' | 'scissors'

/** Rock, paper, scissors, best of three. A choice shows only once both have chosen (it waits on the server). */
export type RpsGame = TwoPlayerGame & {
  kind: 'rps'
  rounds: { picks: Record<string, RpsChoice>; winner: string }[]
  /** Who has chosen in the round now being played. */
  chosen: string[]
  score: Record<string, number>
}

/** Dots and boxes on 4 x 4 boxes: the lines (horizontal row by row, then vertical) and boxes, by owner id. */
export type DotsGame = TwoPlayerGame & {
  kind: 'dots'
  lines: (string | null)[]
  boxes: (string | null)[]
}

/**
 * Sumo, best of three rounds, played live (product owner, 2026-11-25): the game keeps only each round's winner
 * ('draw' when both went over together) and the score; where the players are comes over the socket (SumoFrame).
 */
export type SumoGame = TwoPlayerGame & {
  kind: 'sumo'
  rounds: { winner: string }[]
  score: Record<string, number>
}

/** A player on the sumo platform, as the server last said: where, how fast, and seconds until their next dash. */
export type SumoPlayer = { x: number; y: number; vx: number; vy: number; cooldown: number }

/** The server's word on a sumo match, about twenty times a second while it is being played (server/sumoLive.js). */
export type SumoFrame = {
  type: 'sumo'
  gameId: string
  phase: 'waiting' | 'countdown' | 'playing' | 'roundOver' | 'finished'
  countdown: number
  ready: string[]
  score: Record<string, number>
  roundWinner: string | null
  winner: string | null
  round: {
    time: number
    arena: number
    wind: { x: number; y: number }
    players: Record<string, SumoPlayer>
  } | null
}

/**
 * Football with discs (product owner, 2026-11-25): where every piece and the ball stand (shared/soccer.js's pitch
 * units; the challenger attacks the top goal), the score, and the last shot, which the app plays out again.
 */
export type SoccerGame = TwoPlayerGame & {
  kind: 'soccer'
  pieces: Record<string, { x: number; y: number }[]>
  ball: { x: number; y: number }
  score: Record<string, number>
  shots: number
  lastShot: {
    by: string
    /** The piece shot, 0 to 9: the challenger's five, then the opponent's. */
    piece: number
    shot: { x: number; y: number }
    start: { pieces: Record<string, { x: number; y: number }[]>; ball: { x: number; y: number } }
    end: { pieces: Record<string, { x: number; y: number }[]>; ball: { x: number; y: number } }
    /** Who scored with it, if anyone. */
    goal: string | null
    steps: number
    n: number
    /** It was a pass, and the same player shoots again; how many passes in a row that makes. */
    pass?: boolean
    passes?: number
    /** After a pass that kept the turn: where the ball was set, ahead of the piece that took it. */
    placed?: { x: number; y: number } | null
  } | null
  /** How many passes in a row the player to shoot has made (shared/soccer.js's MOST_PASSES). */
  passes?: number
}

/**
 * Billiards, eight-ball (product owner, 2026-11-25): the balls on the table (shared/pool.js's table units; 0 is the
 * cue ball), each player's group once decided, and the last strike, which the app plays out again.
 */
export type PoolGame = TwoPlayerGame & {
  kind: 'pool'
  balls: { n: number; x: number; y: number }[]
  groups: Record<string, 'solids' | 'stripes' | null>
  shots: number
  lastShot: {
    by: string
    shot: { x: number; y: number }
    start: { n: number; x: number; y: number }[]
    end: { n: number; x: number; y: number }[]
    dropped: number[]
    firstHit: number | null
    /** What was wrong with it: the cue ball down, nothing touched, the other's ball (or the 8) touched first. */
    foul: 'scratch' | 'nothing' | 'wrong' | 'black-first' | null
    steps: number
    n: number
  } | null
}

/** The tower battle (product owner, 2026-11-25), played live: the game keeps only whether it has begun and who won. */
export type BattleGame = TwoPlayerGame & { kind: 'battle'; begun: boolean }

/** Something that happened in the battle since the last frame: a sniper's shot, a soldier falling in a fight, a tower reached. */
export type BattleEvent =
  | { k: 'shot'; by: string; x: number; y: number; hit: 0 | 1 | 2; s: number | null }
  | { k: 'fell'; s: number }
  | { k: 'reach'; team: 'blue' | 'red' }

/** The server's word on a tower battle, ten times a second while it is played (server/battleLive.js). */
export type BattleFrame = {
  type: 'battle'
  gameId: string
  phase: 'waiting' | 'countdown' | 'playing' | 'finished'
  countdown: number
  ready: string[]
  tick: number
  time: number
  /** Each soldier: id, side (0 blue, 1 red), x, speed, doing (0 marching, 1 fighting, 2 fallen), a headshot (1), how long ago he fell. */
  soldiers: [number, 0 | 1, number, number, 0 | 1 | 2, 0 | 1, number][]
  events: BattleEvent[]
  stats: Record<string, { kills: number; heads: number }>
  winner: string | null
}

/**
 * Tanks (product owner, 2026-11-25): the ground (a height for each column, y down; shared/tanks.js), each tank's place
 * and hits left, this turn's wind, and the last turn, which the app plays back: the drive, the shell's path, the
 * ground before it burst, and the tanks it reached.
 */
export type TanksGame = TwoPlayerGame & {
  kind: 'tanks'
  seed: number
  terrain: number[]
  tanks: Record<string, { x: number; hp: number }>
  wind: number
  shots: number
  lastShot: {
    by: string
    from: number
    x: number
    angle: number
    power: number
    wind: number
    before: number[]
    path: [number, number][]
    impact: { x: number; y: number } | null
    direct: string | null
    hits: string[]
    n: number
  } | null
}

/** A backgammon move (shared/backgammon.js): from a point or the bar, to a point or off the board, with which die. */
export type BackgammonMove = { from: number | 'bar'; to: number | 'off'; die: number; hit?: boolean }
export type BackgammonBoard = { points: number[]; bar: { c: number; o: number }; off: { c: number; o: number } }

/**
 * Backgammon, تخته نرد (product owner, 2026-11-25): the board (from the challenger's side, shared/backgammon.js),
 * the throw the player to move has to play (null until they throw), how the game began (each one die), and the
 * last throw and the last turn (its moves, with the board before them), which both phones play back.
 */
export type BackgammonGame = TwoPlayerGame & {
  kind: 'backgammon'
  board: BackgammonBoard
  dice: [number, number] | null
  opening: Record<string, number>
  rolls: number
  turns: number
  lastRoll: { by: string; dice: [number, number]; n: number; opening: boolean; passed: boolean } | null
  lastTurn: { by: string; dice: [number, number]; moves: BackgammonMove[]; before: BackgammonBoard; n: number } | null
  /** How it was won: 1 an ordinary win, 2 a gammon (مارس), 3 a backgammon. */
  winKind: 1 | 2 | 3 | null
}

/** A chess piece (shared/chess.js): upper case white's, lower case black's. */
export type ChessPiece = 'P' | 'N' | 'B' | 'R' | 'Q' | 'K' | 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
export type ChessPosition = {
  board: (ChessPiece | null)[]
  turn: 'w' | 'b'
  castle: { K: boolean; Q: boolean; k: boolean; q: boolean }
  ep: number | null
  half: number
}

/**
 * Chess, شطرنج (product owner, 2026-11-29): the position (shared/chess.js; the challenger plays white), the last
 * move (which the app slides), whether the side to move is in check, and how the game ended.
 */
export type ChessGame = TwoPlayerGame & {
  kind: 'chess'
  pos: ChessPosition
  lastMove: {
    by: string
    from: number
    to: number
    piece: ChessPiece
    taken: ChessPiece | null
    promo: 'q' | 'r' | 'b' | 'n' | null
    castle: 'k' | 'q' | null
    enPassant: boolean
    n: number
  } | null
  moves: number
  check: boolean
  ending: 'checkmate' | 'stalemate' | 'fifty' | 'material' | 'repetition' | 'resign' | 'called-off' | null
}

/** A checkers piece (shared/checkers.js): the challenger's man and king, the other's man and king. */
export type CheckersPiece = 'c' | 'C' | 'o' | 'O'

/**
 * Checkers, چکرز (product owner, 2026-11-29): the board (shared/checkers.js; the challenger at the bottom), the
 * last turn (the squares the piece landed on, which the app plays back, and those of the pieces it took), and how
 * the game ended.
 */
export type CheckersGame = TwoPlayerGame & {
  kind: 'checkers'
  board: (CheckersPiece | null)[]
  lastMove: { by: string; from: number; path: number[]; taken: number[]; piece: CheckersPiece; crowned: boolean; n: number } | null
  moves: number
  ending: 'pieces' | 'blocked' | 'quiet' | 'resign' | 'called-off' | null
}

/**
 * The slingshot battle, تیرکمون (product owner, 2026-11-29): the tower battle seen from the side, played live; the game
 * keeps whether it has begun, who won, and the field drawn for it (its hills, shared/siege.js).
 */
export type SiegeGame = TwoPlayerGame & { kind: 'siege'; begun: boolean; field?: { hills: { x: number; h: number; w: number }[] } }

/** Something that happened in the slingshot battle since the last frame: a throw, a burst, a soldier falling in a fight, a tower reached. */
export type SiegeEvent =
  | { k: 'throw'; by: string; angle: number; power: number }
  | { k: 'boom'; by: string; x: number; y: number; kills: number[] }
  | { k: 'fell'; s: number }
  | { k: 'reach'; team: 'blue' | 'red' }

/** The server's word on a slingshot battle, ten times a second while it is played (server/siegeLive.js). */
export type SiegeFrame = {
  type: 'siege'
  gameId: string
  phase: 'waiting' | 'countdown' | 'playing' | 'finished'
  countdown: number
  ready: string[]
  tick: number
  time: number
  /** Each soldier: id, side (0 blue, 1 red), x, speed, doing (0 marching, 1 fighting, 2 fallen), felled by a bomb (1), how long ago he fell. */
  soldiers: [number, 0 | 1, number, number, 0 | 1 | 2, 0 | 1, number][]
  events: SiegeEvent[]
  stats: Record<string, { kills: number; throws: number }>
  winner: string | null
}

export type ChatGame =
  | DozGame
  | LaddersGame
  | Connect4Game
  | RpsGame
  | DotsGame
  | SumoGame
  | SoccerGame
  | PoolGame
  | BattleGame
  | TanksGame
  | BackgammonGame
  | ChessGame
  | CheckersGame
  | SiegeGame
export type GameKind = 'doz' | 'ladders' | 'connect4' | 'rps' | 'dots' | 'sumo' | 'soccer' | 'pool' | 'battle' | 'tanks' | 'backgammon' | 'chess' | 'checkers' | 'siege'

export type SocialMessage = {
  id: string
  fromUserId: string
  createdAt: string
  type: 'text' | 'card' | 'game' | 'media' | 'voice' | 'file'
  text?: string
  /** A photo or video (type 'media'); its file is fetched with the member's token (fetchMediaUrl). */
  media?: ChatMedia
  /** A voice message (type 'voice'). */
  voice?: ChatVoice
  /** A document (type 'file'): PDF, Word, a zip… */
  file?: ChatFile
  /** The message this one answers; it may have been edited since, or deleted. */
  replyToId?: string
  editedAt?: string
  /** Who reacted and with what: user id -> one of the six reaction emoji. At most one per person. */
  reactions?: Record<string, string>
  /** When the person it was sent to read it; absent until then (and on messages read before this was recorded). */
  readAt?: string
  card?: SocialCard
  game?: ChatGame
}

export type ChatFile = {
  id: string
  name: string
  /** Its extension, lower case ("pdf"). */
  ext: string
  mime: string
  size: number
}

export type ChatVoice = {
  id: string
  mime: string
  size: number
  /** Its length in seconds (one decimal). */
  duration: number
  /** Its waveform, measured while recording: heights from 0 to 99. */
  bars: number[]
}

export type ChatMedia = {
  id: string
  kind: 'image' | 'video'
  mime: string
  size: number
  /** Its size on screen when sent, for the bubble's shape before the file arrives; absent if unknown. */
  width?: number | null
  height?: number | null
  /** A video's length in whole seconds. */
  duration?: number
}

export type SocialThread = {
  peer: SocialPeer
  updatedAt: string
  unread: number
  preview: string
  /** A Doz game with this person is waiting for my move. */
  dozTurn?: boolean
  /** When I pinned this chat to the top of my list, if I did. */
  pinnedAt?: string | null
  /** I muted this chat: it shows its unread mark but does not count towards the badges. */
  muted?: boolean
}

export type ProjectInvite = {
  id: string
  toUserId: string
  toProfileId: string
  toName: string
  toSkillName?: string | null
  message: string
  meetAt?: string | null
  reservationId?: string | null
  status: 'pending' | 'accepted' | 'declined'
  approved?: boolean
  createdAt: string
  updatedAt?: string
}

export type ProjectJoinRequest = {
  id: string
  fromUserId: string
  fromName: string
  fromContact?: string
  fromSkillName?: string | null
  fromProfileId?: string | null
  message: string
  meetAt?: string | null
  reservationId?: string | null
  status: 'pending' | 'accepted' | 'declined'
  createdAt: string
  updatedAt?: string
}

export type ProjectMember = {
  userId: string
  name: string
  contact?: string
  role: 'owner' | 'member'
  joinedAt: string
}

export type Project = {
  id: string
  ownerId: string
  ownerName: string
  ownerContact: string
  title: string
  description: string
  neededSkills: string[]
  invites: ProjectInvite[]
  joinRequests?: ProjectJoinRequest[]
  members: ProjectMember[]
  status: 'open' | 'closed'
  approved?: boolean
  createdAt: string
  myJoinRequest?: Pick<ProjectJoinRequest, 'id' | 'status' | 'message' | 'createdAt'> | null
}

export type AdminInviteRow = {
  id: string
  type: 'project' | 'collab'
  projectId: string | null
  projectTitle: string
  ownerName: string
  toName?: string
  fromName?: string
  fromContact?: string
  message: string
  status: string
  approved?: boolean
  createdAt: string
}

export type ProjectInviteView = {
  project: Project
  invite: ProjectInvite
}

export type IncomingJoinRequestView = {
  project: Project
  joinRequest: ProjectJoinRequest
}

export type DayStat = {
  date: string
  orders: number
  revenue: number
  cancelled: number
}

export type StaffRole = 'manager' | 'barista'

export type StaffPermission =
  | 'orders'
  | 'accounting'
  | 'skills'
  | 'projects'
  | 'invites'
  | 'qr'
  | 'staff'

export type Staff = {
  id: string
  username: string
  name: string
  role: StaffRole
  roleLabel: string
  permissions: StaffPermission[]
  salary?: number
}

export type AccountingCustomer = {
  id: string
  userId: string | null
  name: string
  contact: string
  orderCount: number
  totalSpent: number
  lastOrderAt: string
}

export type StaffSalary = {
  id: string
  name: string
  username: string
  role: StaffRole
  roleLabel: string
  salary: number
}

export type Accounting = {
  today: DayStat & { active: number }
  series: DayStat[]
  topItems: { name: string; qty: number; revenue: number }[]
  totalOrders: number
  seatCount: number
  customerCount: number
  customers: AccountingCustomer[]
  salaries: StaffSalary[]
  /** The payroll is shown only to roles that see salaries (owner, accountant); only the owner changes it. */
  showSalaries?: boolean
  canEditSalaries?: boolean
  totalSalaries: number
  /** Sent only to the owner, who may clear the figures: every order, and how many of them are still open. */
  canResetStats?: boolean
  orderCount?: number
  openOrders?: number
}
