import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  clearUserToken,
  deleteSocialMessage,
  editSocialMessage,
  reactToMessage,
  fetchMe,
  fetchSocialThread,
  fetchSocialThreads,
  getUserToken,
  keptAnswer,
  respondJoinRequest,
  respondProjectInvite,
  rememberMediaUrl,
  sendSocialMedia,
  sendSocialFile,
  sendSocialMessage,
  sendSocialVoice,
  unblockUser,
  updateProposalStatus,
} from '../api'
import { prepareMedia } from '../chatMedia'
import { ALBUM_MAX } from '../chatAlbums'
import VoiceCompose from '../components/VoiceCompose'
import ImageCrop from '../components/ImageCrop'
import { ReportSheet } from '../components/Safety'

/** Documents a chat takes (the server's DOCUMENT_TYPES), for the picker. */
const DOCUMENT_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.txt,.csv,.md,.zip,.rar,.7z,.pages,.numbers,.key,.epub,.psd,.ai,.fig,.sketch,.mp3,.m4a,.wav'
import type { VoiceDraft } from '../voice'
import ChatMessageList, { replyPreview } from '../components/ChatMessageList'
import ViewportReadout from '../components/ViewportReadout'
import { GAMES, isGameKind } from '../games'
import MessageMenu from '../components/MessageMenu'
import PresenceAvatar from '../components/PresenceAvatar'
import { BackButton, OptionsButton } from '../components/RoundButton'
import ThreadMenu from '../components/ThreadMenu'
import type { DozScore } from '../components/DozGame'
import { useNearScreen } from '../usePaging'
import { recallShown, rememberShown } from '../shownSnapshots'
import { clearDraft, readDraft, saveDraft } from '../drafts'
import {
  sendTyping,
  usePeerActivity,
  usePresence,
  useRealtimeConnected,
  useThreadEvents,
} from '../realtime'
import type {
  ChatGame,
  Connect4Game as Connect4State,
  DotsGame as DotsState,
  BattleGame as BattleState,
  TanksGame as TanksState,
  BackgammonGame as BackgammonState,
  PoolGame as PoolState,
  SoccerGame as SoccerState,
  SumoGame as SumoState,
  DozGame as DozGameState,
  GameKind,
  LaddersGame as LaddersState,
  RpsGame as RpsState,
  SocialMessage,
  SocialPeer,
  User,
} from '../types'
import { useThreadReading } from '../useThreadReading'
import { formatLastSeen } from '../utils'
import { botLevelLabel } from '../botLevels'
import ChatSearch from '../components/ChatSearch'

/**
 * Messages and Doz moves arrive over the live socket. The thread is still re-read now and then to pick up what
 * the socket does not carry, and quickly whenever the socket is down. (Games keep their own pace: GamePage.)
 */
const POLL_LIVE_MS = 20_000
const POLL_MS = 2500

// A chat can hold several kinds of game; each has its own latest one. Doz games carry no kind.
const kindOfGame = (g: ChatGame): GameKind => g.kind ?? 'doz'

function latestOf<K extends GameKind>(messages: SocialMessage[], kind: K): Extract<ChatGame, { kind?: K extends 'doz' ? undefined : K }> | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const g = messages[i].game
    if (g && kindOfGame(g) === kind) return g as Extract<ChatGame, { kind?: K extends 'doz' ? undefined : K }>
  }
  return null
}


/** Whether a game is waiting for this person (as the server's awaitsMove: in rock-paper-scissors, both choose). */
function awaitsMe(g: ChatGame | null, userId: string | undefined) {
  if (!g || !userId || g.status !== 'active') return false
  if (g.kind === 'rps') return !g.chosen.includes(userId)
  // Sumo has no turns: the one invited is awaited until the first round has been played (server games.js).
  if (g.kind === 'sumo') return userId === g.opponentId && g.rounds.length === 0
  if (g.kind === 'battle') return userId === g.opponentId && !g.begun
  return g.turnUserId === userId
}

/** How long after a chat opens before scrolling to its top reads older messages (see loadOlder). */
const OLDER_PAGES_AFTER_MS = 400
/** A jump to a found message reads at most this many older pages (80 messages each) to reach it. */
const JUMP_MAX_PAGES = 60
/** How long a found message stays lit after the jump to it. */
const FOUND_LIGHT_MS = 1800

/** `extra` added to `list`, each message once; a newer copy of one already there replaces it. */
function mergeById(list: SocialMessage[], extra: SocialMessage[]) {
  const byId = new Map(list.map((m) => [m.id, m]))
  for (const m of extra) byId.set(m.id, m)
  return [...byId.values()]
}

/** What a chat last showed, so opening it again draws at once (see shownSnapshots.ts). */
type ChatSnapshot = {
  peer: SocialPeer | null
  messages: SocialMessage[]
  replyTargets: SocialMessage[]
  hasOlder: boolean
  olderRead: boolean
  dozScore: DozScore
  readAt: { mine: string | null; peer: string | null }
}

/** A reader this close to the end of the chat is kept there when the message box changes height. */
const KEEP_AT_END_PX = 80

/** The jump button never shows a larger number of unread messages than this. */
const MAX_JUMP_COUNT = 99

/** While I record a voice message, the other person is reminded this often (their sign lasts four seconds). */
const RECORDING_SIGN_EVERY_MS = 2_000

/** The options open this far under their button, clear of its shadow. */
const OPTIONS_MENU_GAP_PX = 12

/**
 * Diagnostics on the developer's own machine only (the address is localhost, as in the iOS Simulator): what the
 * browser reports about the screen and where the fixed rows are, sent to the local server's console a moment
 * after each change. Never on the real site.
 */
function reportViewport(compose: HTMLElement) {
  if (window.location.hostname !== 'localhost') return
  window.setTimeout(() => {
    const v = window.visualViewport
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;pointer-events:none'
    document.body.appendChild(probe)
    const head = document.querySelector('.social-chat-head')?.getBoundingClientRect()
    const box = compose.getBoundingClientRect()
    const data = {
      vvH: v?.height, vvTop: v?.offsetTop, vvPageTop: v?.pageTop, innerH: window.innerHeight,
      clientH: document.documentElement.clientHeight, scrollY: window.scrollY, docH: document.documentElement.scrollHeight,
      fixedZero: probe.getBoundingClientRect().top, headTop: head?.top, boxTop: box.top, boxBottom: box.bottom,
      focused: document.activeElement?.tagName, ua: navigator.userAgent.slice(0, 60),
    }
    probe.remove()
    navigator.sendBeacon('/api/debug/viewport', JSON.stringify(data))
  }, 350)
}

export default function SocialChatPage() {
  const { peerId = '' } = useParams()
  const navigate = useNavigate()
  // `?vv` in the address shows what the browser reports about the screen (ViewportReadout), for the keyboard.
  const showViewport = new URLSearchParams(useLocation().search).has('vv')
  // The fun page opens a chat with `{ game: <kind> }` (the game picked there) to land straight on its board;
  // `{ doz: true }`, from before games were picked there, still asks to play.
  const arrivalState = useLocation().state as { doz?: boolean; game?: GameKind; computer?: boolean } | null
  const requestedGame = isGameKind(arrivalState?.game) ? arrivalState.game : null
  const dozRequested = Boolean(arrivalState?.doz || requestedGame)
  // The page is keyed by the person (App.tsx), so this is read once per chat opened.
  const [snapshot] = useState(() => recallShown<ChatSnapshot>(`chat:${peerId}`))
  const [user, setUser] = useState<User | null>(() => keptAnswer<{ user: User }>('me')?.user ?? null)
  const [authChecking, setAuthChecking] = useState(() => !keptAnswer('me'))
  const [peer, setPeer] = useState<SocialPeer | null>(snapshot?.peer ?? null)
  // A block between us (product owner, 2026-11-22): 'me' when I blocked them, 'them' when they blocked me. The
  // chat then shows a note instead of messages, and no message box.
  const [blocked, setBlocked] = useState<'me' | 'them' | null>(null)
  const [unblocking, setUnblocking] = useState(false)
  // One of their messages being reported.
  const [reporting, setReporting] = useState<SocialMessage | null>(null)
  // The chat messages read so far (the newest page, and older pages as the reader scrolls up) and the latest
  // game of each kind.
  const [messages, setMessages] = useState<SocialMessage[]>(snapshot?.messages ?? [])
  // Older messages exist before the oldest one read, and a read of them is on its way.
  const [hasOlder, setHasOlder] = useState(snapshot?.hasOlder ?? false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  // Older pages have been added: a re-read of the newest page then keeps them instead of starting over.
  const olderReadRef = useRef(snapshot?.olderRead ?? false)
  // Messages further back that something read replies to, so a reply can say what it answers.
  const [replyTargets, setReplyTargets] = useState<SocialMessage[]>(snapshot?.replyTargets ?? [])
  // The pair's Doz tally over the whole chat, as the server counts it.
  const [dozScore, setDozScore] = useState<DozScore>(snapshot?.dozScore ?? { mine: 0, theirs: 0, draws: 0 })
  // The same messages for code that runs outside a render (a read merging into them).
  const messagesRef = useRef<SocialMessage[]>(snapshot?.messages ?? [])
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])
  // Searching inside this chat (ChatSearch): its field takes the place of the top row while it is open.
  const [searching, setSearching] = useState(false)
  // The box the messages scroll in (.social-chat-body). The page itself never scrolls (App.css), so every
  // "where is the reader" below reads this box, not the window.
  const [list, setList] = useState<HTMLDivElement | null>(null)
  // How far each of us has read, as of the thread's last read from the server.
  const [readAt, setReadAt] = useState<{ mine: string | null; peer: string | null }>(
    snapshot?.readAt ?? { mine: null, peer: null },
  )
  const [text, setText] = useState('')
  // A chat opened before in this visit shows its snapshot straight away; the server's answer follows.
  const [loading, setLoading] = useState(!snapshot)
  // The chat's own actions, open from the options button. Whether it is pinned or muted is asked for when the
  // button is pressed, since the chat page does not otherwise know.
  const [options, setOptions] = useState<{
    anchor: HTMLElement
    pinned: boolean
    muted: boolean
    canPinMore: boolean
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // What the message box is doing besides writing a new message: answering one, or changing one of mine.
  const [replyTo, setReplyTo] = useState<SocialMessage | null>(null)
  const [editing, setEditing] = useState<SocialMessage | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  // A photo or video on its way (how much of it has gone, 0 to 1), or why the last one did not go. Shown over
  // the message box, where the person is looking, rather than at the top of the chat.
  const [upload, setUpload] = useState<{
    video: boolean
    progress: number
    at: number
    of: number
    file?: boolean
  } | null>(null)
  const [uploadError, setUploadError] = useState('')
  // A photo chosen on its own waits in the cropper before it is sent (product owner, 2026-11-21). Several at
  // once, and videos, go as they are.
  const [cropping, setCropping] = useState<File | null>(null)
  // A voice message is being recorded or reviewed: its strip takes the message box's place.
  const [voiceActive, setVoiceActive] = useState(false)
  // What they are doing in this chat right now: typing (the bubble in the list, and the line under their name)
  // or recording a voice message (the line, and a pulsing mic under their picture). Product owner, 2026-11-23.
  const peerActivity = usePeerActivity(peerId)
  const peerTyping = peerActivity === 'typing'
  // My own microphone is recording: the other person is told every two seconds until it stops (an unsent sign
  // fades on its own a few seconds later, as typing does).
  const [recordingVoice, setRecordingVoice] = useState(false)
  useEffect(() => {
    if (!recordingVoice || !peerId) return
    sendTyping(peerId, 'recording')
    const timer = window.setInterval(() => sendTyping(peerId, 'recording'), RECORDING_SIGN_EVERY_MS)
    return () => window.clearInterval(timer)
  }, [recordingVoice, peerId])
  const live = useRealtimeConnected()
  // Live presence when the socket is up; otherwise what the server said when the thread was last read.
  const presence = usePresence(peerId)
  const peerOnline = presence.online ?? peer?.online ?? false
  const peerLastSeen = presence.lastSeenAt || peer?.lastSeenAt || null
  // Games are offered while the other person is online. They are played on a page of their own (GamePage,
  // 2026-11-25), not over the chat. The computer has no chat: its games are all there is, so its chat goes there.
  const vsComputer = Boolean(arrivalState?.computer || peer?.bot)
  // A thread read that started before a local change (a sent message, a Doz move) must not overwrite it.
  const loadGenRef = useRef(0)

  const chatMessages = useMemo(
    () => messages.filter((m) => m.type !== 'game'),
    [messages],
  )
  const game = useMemo(() => latestOf(messages, 'doz') as DozGameState | null, [messages])
  const ladders = useMemo(() => latestOf(messages, 'ladders') as LaddersState | null, [messages])
  const connect4 = useMemo(() => latestOf(messages, 'connect4') as Connect4State | null, [messages])
  const rps = useMemo(() => latestOf(messages, 'rps') as RpsState | null, [messages])
  const dots = useMemo(() => latestOf(messages, 'dots') as DotsState | null, [messages])
  const sumo = useMemo(() => latestOf(messages, 'sumo') as SumoState | null, [messages])
  const soccer = useMemo(() => latestOf(messages, 'soccer') as SoccerState | null, [messages])
  const pool = useMemo(() => latestOf(messages, 'pool') as PoolState | null, [messages])
  const battle = useMemo(() => latestOf(messages, 'battle') as BattleState | null, [messages])
  const tanks = useMemo(() => latestOf(messages, 'tanks') as TanksState | null, [messages])
  const backgammon = useMemo(() => latestOf(messages, 'backgammon') as BackgammonState | null, [messages])
  const chess = useMemo(() => latestOf(messages, 'chess'), [messages])
  const checkers = useMemo(() => latestOf(messages, 'checkers'), [messages])
  const siege = useMemo(() => latestOf(messages, 'siege'), [messages])
  const latest: Record<GameKind, ChatGame | null> = { doz: game, ladders, connect4, rps, dots, sumo, soccer, pool, battle, tanks, backgammon, chess, checkers, siege }
  // The menu that picks a game (open from the games button); the one picked opens on its own page.
  const [gamePicker, setGamePicker] = useState<HTMLElement | null>(null)
  const myTurnIn = (kind: GameKind) => awaitsMe(latest[kind], user?.id)
  // The games with this person waiting for my move: the games button is ringed, with how many on it.
  const myGameTurns = GAMES.filter((g) => myTurnIn(g.kind)).length
  const myGameTurn = myGameTurns > 0
  const myId = user?.id

  const load = useCallback(async () => {
    if (!peerId) return
    const gen = ++loadGenRef.current
    try {
      const data = await fetchSocialThread(peerId)
      if (gen !== loadGenRef.current) return
      setPeer(data.peer)
      setBlocked(data.blocked ?? null)
      // The newest page replaces what was read of it. Older pages read meanwhile stay above it, as long as
      // the two still meet (they share a message); otherwise the chat starts over from this page.
      const page = data.messages
      const pageIds = new Set(page.map((m) => m.id))
      const prevChat = messagesRef.current.filter((m) => m.type !== 'game')
      const meets = prevChat.length === 0 || prevChat.some((m) => pageIds.has(m.id))
      const first = page[0]
      const older =
        olderReadRef.current && meets && first
          ? prevChat.filter((m) => !pageIds.has(m.id) && m.createdAt < first.createdAt)
          : []
      if (older.length === 0) {
        olderReadRef.current = false
        setHasOlder(data.hasMore)
      }
      setMessages([...older, ...page, ...data.games])
      setReplyTargets((prev) => mergeById(prev, data.replyTargets))
      setDozScore(data.dozScore)
      setReadAt({ mine: data.readAt, peer: data.peerReadAt })
      setError('')
    } catch (e) {
      if (gen !== loadGenRef.current) return
      setError(e instanceof Error ? e.message : 'بارگذاری گفتگو ناموفق بود')
    } finally {
      // A dropped read says nothing about the thread yet; a later one ends the loading state.
      if (gen === loadGenRef.current) setLoading(false)
    }
  }, [peerId])

  const markLocalChange = useCallback(() => {
    loadGenRef.current += 1
  }, [])

  // Reading further back: the page before the oldest message read, added above it. The reader stays on the
  // message they were looking at; the page grows above them.
  const keepFromEndRef = useRef<number | null>(null)
  const loadOlder = useCallback(async () => {
    const oldest = messagesRef.current.find((m) => m.type !== 'game')
    if (!peerId || !oldest) return
    setLoadingOlder(true)
    try {
      const data = await fetchSocialThread(peerId, oldest.id)
      const known = new Set(messagesRef.current.map((m) => m.id))
      const added = data.messages.filter((m) => !known.has(m.id))
      if (list) keepFromEndRef.current = list.scrollHeight - list.scrollTop
      olderReadRef.current = true
      setMessages((prev) => [...added, ...prev])
      setReplyTargets((prev) => mergeById(prev, data.replyTargets))
      setHasOlder(data.hasMore)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری پیام‌های قبلی ناموفق بود')
    } finally {
      setLoadingOlder(false)
    }
  }, [peerId, list])

  useLayoutEffect(() => {
    const fromEnd = keepFromEndRef.current
    if (fromEnd === null || !list) return
    keepFromEndRef.current = null
    // Instant: smooth scrolling would otherwise glide there and show the jump.
    list.scrollTo({ top: list.scrollHeight - fromEnd, behavior: 'instant' })
  }, [messages, list])

  // Older pages, for a jump that has to reach further back than what is loaded.
  const hasOlderRef = useRef(hasOlder)
  useEffect(() => {
    hasOlderRef.current = hasOlder
  }, [hasOlder])

  /**
   * Goes to a message a search found: the pages before the loaded ones are read until it is among them (or the
   * chat has no more), then it is brought to the middle of the screen and lit for a moment.
   */
  async function jumpToMessage(messageId: string) {
    const painted = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    for (let pages = 0; pages < JUMP_MAX_PAGES; pages++) {
      if (messagesRef.current.some((m) => m.id === messageId) || !hasOlderRef.current) break
      await loadOlder()
      // The new page is drawn (and the reader's place kept) before looking again.
      await painted()
    }
    await painted()
    const row = document.getElementById(`msg-${messageId}`)
    if (!row) {
      setError('این پیام دیگر در گفتگو نیست')
      return
    }
    row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    row.classList.remove('msg-found')
    // Read once so the light starts again when the same message is chosen twice in a row.
    void row.offsetWidth
    row.classList.add('msg-found')
    window.setTimeout(() => row.classList.remove('msg-found'), FOUND_LIGHT_MS)
  }

  // Older pages are only asked for once the chat has opened at its place (the end, or the first unread
  // message); before that the top of the list is briefly on screen and would ask for them at once.
  const [olderAllowed, setOlderAllowed] = useState(false)
  useEffect(() => {
    if (loading) return
    const t = window.setTimeout(() => setOlderAllowed(true), OLDER_PAGES_AFTER_MS)
    return () => window.clearTimeout(t)
  }, [loading])

  // Adds a message, or replaces the copy already in the list: the sender gets its own message twice, once as
  // the answer to the request and once over the socket, in either order.
  const applyMessage = useCallback((message: SocialMessage) => {
    loadGenRef.current += 1
    setMessages((prev) => {
      const idx = prev.findIndex(
        (m) => m.id === message.id || (message.game && m.game?.id === message.game.id),
      )
      if (idx === -1) return [...prev, message]
      const next = prev.slice()
      next[idx] = message
      return next
    })
  }, [])

  useEffect(() => {
    const token = getUserToken()
    if (!token) {
      setAuthChecking(false)
      return
    }
    fetchMe()
      .then((data) => setUser(data.user))
      .catch(() => clearUserToken())
      .finally(() => setAuthChecking(false))
  }, [])

  useEffect(() => {
    if (!user || !peerId) return
    load()
  }, [user, peerId, load])

  // What is on screen becomes this chat's snapshot, for the next time it is opened.
  useEffect(() => {
    if (loading) return
    rememberShown(`chat:${peerId}`, {
      peer,
      messages,
      replyTargets,
      hasOlder,
      olderRead: olderReadRef.current,
      dozScore,
      readAt,
    } satisfies ChatSnapshot)
  }, [loading, peerId, peer, messages, replyTargets, hasOlder, dozScore, readAt])

  useEffect(() => {
    if (!user || !peerId) return
    const t = window.setInterval(
      () => {
        load()
      },
      live ? POLL_LIVE_MS : POLL_MS,
    )
    return () => window.clearInterval(t)
  }, [user, peerId, load, live])

  // Whatever happened while the socket was down is caught up the moment it is back.
  useEffect(() => {
    if (live && user && peerId) load()
  }, [live, user, peerId, load])

  useThreadEvents((event) => {
    if (event.peerId !== peerId) return
    if (event.message) applyMessage(event.message)
    if (event.deletedId) removeMessage(event.deletedId)
    // Also picks up what the socket does not carry: card changes and how far the other person has read.
    load()
  })

  // Arriving to play (an older link to Doz, or a game asked for by name): the game picked opens on its page
  // straight away. Without one, the one game running between the two opens; with several, or none, the games menu
  // opens under the games button. Once per visit.
  const gamesButton = useRef<HTMLButtonElement>(null)
  const arrivedToPlay = useRef(dozRequested)
  const openGame = useCallback(
    (kind: GameKind, replace = false) => navigate(`/play/${peerId}/${kind}`, { replace, state: { back: `/social/${peerId}` } }),
    [navigate, peerId],
  )
  useEffect(() => {
    if (loading || !arrivedToPlay.current) return
    arrivedToPlay.current = false
    const running = GAMES.filter((g) => latest[g.kind]?.status === 'active')
    if (requestedGame) openGame(requestedGame, true)
    else if (running.length === 1) openGame(running[0].kind, true)
    else if (gamesButton.current) setGamePicker(gamesButton.current)
    // `latest` is rebuilt every render from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, game, ladders, connect4, rps, dots, sumo, soccer, pool, battle, tanks, backgammon, chess, checkers, siege])

  const canSend = text.trim().length > 0

  // A draft left in this chat comes back into the message box. Its reply target needs the messages, so that
  // part waits for the thread's first read; a target that was deleted meanwhile is simply dropped.
  useEffect(() => {
    if (!myId || !peerId) return
    setText(readDraft(myId, peerId)?.text || '')
    setEditing(null)
    setReplyTo(null)
  }, [myId, peerId])

  const draftReplyRestored = useRef('')
  useEffect(() => {
    if (!myId || !peerId || loading || draftReplyRestored.current === `${myId}:${peerId}`) return
    draftReplyRestored.current = `${myId}:${peerId}`
    const replyToId = readDraft(myId, peerId)?.replyToId
    const target = replyToId ? [...messages, ...replyTargets].find((m) => m.id === replyToId) : undefined
    if (target) setReplyTo(target)
    // Only the first read of a chat restores the reply; later message changes must not bring it back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myId, peerId, loading])

  /** Remembers what is in the message box as this chat's draft. Editing a sent message is not a draft. */
  function keepDraft(nextText: string, nextReplyTo: SocialMessage | null) {
    if (!myId || editing) return
    saveDraft(myId, peerId, { text: nextText, replyToId: nextReplyTo?.id })
  }

  // The top row and the message box are fixed to the screen, and only the message list scrolls (the page never
  // does), so they stay exactly where they are while the messages pass under them, keyboard up or down. Two
  // things are measured for that: how tall the message box is (the last message keeps that much room under it),
  // and the part of the screen still showing, so the row stays at its top, the box sits on the keyboard, not
  // behind it, and the list fills the room between.
  const pageRef = useRef<HTMLDivElement>(null)
  const composeRef = useRef<HTMLFormElement>(null)
  const onScreen = !authChecking && Boolean(user)
  useEffect(() => {
    const page = pageRef.current
    const compose = composeRef.current
    if (!onScreen || !page || !compose || !list) return
    const view = window.visualViewport
    // A point fixed to the screen's top: where it really is on screen says how far iOS has moved everything
    // fixed. Measured from the screen, not taken from visualViewport.offsetTop, which iOS updates late while
    // its keyboard comes up or it moves the page as one types (product owner, 2026-11-23: the box jumped while
    // typing; the Simulator showed offsetTop 0 for a moment while everything fixed was already 100px up).
    const anchor = document.createElement('div')
    anchor.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;pointer-events:none'
    page.appendChild(anchor)
    let frame = 0
    // The height of the part of the screen showing. iOS gives it twice (visualViewport.height, innerHeight) and
    // either can stay behind when its keyboard comes or goes: in the Simulator, innerHeight kept the keyboard's
    // height after it went, and visualViewport.height kept the full height while it was up. So the one that has
    // just changed is the one believed; when both change, the smaller (the keyboard has come, or both agree).
    let seen = { view: view?.height ?? window.innerHeight, inner: window.innerHeight }
    let height = Math.min(seen.view, seen.inner)
    const fit = () => {
      if (!view) return
      const now = { view: view.height, inner: window.innerHeight }
      const viewMoved = now.view !== seen.view
      const innerMoved = now.inner !== seen.inner
      if (viewMoved && !innerMoved) height = now.view
      else if (innerMoved && !viewMoved) height = now.inner
      else if (viewMoved && innerMoved) height = Math.min(now.view, now.inner)
      seen = now
      // Where that part begins, in the coordinates fixed rows are placed in: from where a point fixed to the top
      // really is on screen.
      const top = Math.max(0, -anchor.getBoundingClientRect().top)
      // The message list is not fixed but sits in the page, so its top is measured from the page's own top.
      const listTop = Math.max(0, -page.getBoundingClientRect().top)
      // When the room changes (the keyboard comes or goes) the reader stays the same distance from the end, as
      // in any chat: the messages that were just above the message box are still just above it.
      const fromEnd = list.scrollHeight - list.scrollTop - list.clientHeight
      const resized = page.style.getPropertyValue('--view-height') !== `${height}px`
      page.style.setProperty('--view-top', `${top}px`)
      page.style.setProperty('--list-top', `${listTop}px`)
      page.style.setProperty('--view-height', `${height}px`)
      if (resized) list.scrollTop = list.scrollHeight - list.clientHeight - fromEnd
      // The keyboard is up when it takes a good part of the page: the home indicator's room under the message
      // box is then not needed (the box sits on the keyboard).
      page.classList.toggle('keyboard-up', document.documentElement.clientHeight - height > 120)
      reportViewport(compose)
    }
    // Once per frame, whatever asked: the viewport, the page scrolling, a key typed, the box gaining focus.
    const refit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    }
    const room = new ResizeObserver(() => {
      const before = page.style.getPropertyValue('--compose-h')
      page.style.setProperty('--compose-h', `${compose.offsetHeight}px`)
      // The last message moves with that room; a reader who was at the end stays at the end.
      const fromEnd = list.scrollHeight - list.scrollTop - list.clientHeight
      if (before && fromEnd < KEEP_AT_END_PX) {
        list.scrollTo({ top: list.scrollHeight, behavior: 'instant' })
      }
    })
    room.observe(compose)
    fit()
    // Diagnostics on a developer's machine: `?devfocus` puts the cursor in the message box, as a tap would.
    if (window.location.hostname === 'localhost' && window.location.search.includes('devfocus')) {
      window.setTimeout(() => compose.querySelector('input')?.focus(), 1500)
    }
    view?.addEventListener('resize', refit)
    view?.addEventListener('scroll', refit)
    window.addEventListener('scroll', refit, { passive: true })
    compose.addEventListener('input', refit)
    compose.addEventListener('focusin', refit)
    compose.addEventListener('focusout', refit)
    // The keyboard goes away over a moment after the box lets go of the focus, and iOS may tell of it late.
    const later: number[] = []
    const afterBlur = () => later.push(window.setTimeout(refit, 350), window.setTimeout(refit, 800))
    compose.addEventListener('focusout', afterBlur)
    return () => {
      later.forEach((t) => window.clearTimeout(t))
      compose.removeEventListener('focusout', afterBlur)
      room.disconnect()
      cancelAnimationFrame(frame)
      anchor.remove()
      view?.removeEventListener('resize', refit)
      view?.removeEventListener('scroll', refit)
      window.removeEventListener('scroll', refit)
      compose.removeEventListener('input', refit)
      compose.removeEventListener('focusin', refit)
      compose.removeEventListener('focusout', refit)
    }
  }, [onScreen, list])

  const olderRef = useNearScreen(
    hasOlder && olderAllowed && !loadingOlder ? loadOlder : null,
    chatMessages.length,
  )

  const reading = useThreadReading({
    peerId,
    myUserId: user?.id || '',
    list,
    messages: chatMessages,
    serverReadAt: readAt.mine,
    ready: !loading && Boolean(user),
    covered: false,
    peerTyping,
  })

  function removeMessage(messageId: string) {
    markLocalChange()
    setMessages((prev) => prev.filter((m) => m.id !== messageId))
    setReplyTo((current) => (current?.id === messageId ? null : current))
    if (myId && replyTo?.id === messageId && !editing) saveDraft(myId, peerId, { text })
    setEditing((current) => {
      if (current?.id === messageId) setText('')
      return current?.id === messageId ? null : current
    })
  }

  /**
   * Puts the cursor in the message box without moving the chat. A plain focus() made iOS scroll the whole page
   * (top row and message box with it) to "show" the box, which already sits on the keyboard (product owner,
   * 2026-11-21, starting a reply). preventScroll stops that; and if iOS still moves the page while its keyboard
   * comes up, the chat goes back to the same distance from its end.
   */
  function focusComposer() {
    const input = inputRef.current
    if (!input || !list) return
    const fromEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight
    const before = fromEnd()
    input.focus({ preventScroll: true })
    const settle = () => {
      if (Math.abs(fromEnd() - before) > 2) {
        list.scrollTo({ top: list.scrollHeight - list.clientHeight - before, behavior: 'instant' })
      }
    }
    for (const ms of [60, 320, 650]) window.setTimeout(settle, ms)
  }

  function startReply(message: SocialMessage) {
    // Leaving an edit for a reply brings the draft's own text back.
    const draftText = editing ? (myId && readDraft(myId, peerId)?.text) || '' : text
    if (editing) setText(draftText)
    setEditing(null)
    setReplyTo(message)
    if (myId) saveDraft(myId, peerId, { text: draftText, replyToId: message.id })
    focusComposer()
  }

  function startEdit(message: SocialMessage) {
    // The draft stays stored while a sent message is being changed, and returns when the edit ends.
    setReplyTo(null)
    setEditing(message)
    setText(message.text || '')
    focusComposer()
  }

  function cancelCompose() {
    if (editing) {
      setEditing(null)
      setText((myId && readDraft(myId, peerId)?.text) || '')
      return
    }
    setReplyTo(null)
    keepDraft(text, null)
  }

  /** Shows my reaction at once, then tells the server; a refusal puts the message back as it was. */
  async function react(message: SocialMessage, emoji: string | null) {
    if (!user) return
    const reactions = { ...(message.reactions || {}) }
    if (emoji) reactions[user.id] = emoji
    else delete reactions[user.id]
    applyMessage({ ...message, reactions: Object.keys(reactions).length ? reactions : undefined })
    try {
      applyMessage((await reactToMessage(peerId, message.id, emoji)).message)
    } catch (e) {
      applyMessage(message)
      setError(e instanceof Error ? e.message : 'ثبت واکنش ناموفق بود')
    }
  }

  async function removeOwn(message: SocialMessage) {
    if (!confirm('این پیام برای هر دو نفر حذف شود؟')) return
    setBusy(true)
    setError('')
    try {
      await deleteSocialMessage(peerId, message.id)
      removeMessage(message.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'حذف پیام ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function send() {
    if (!peerId || text.trim().length < 1) return
    // Writing one message after another: if the box had the keyboard, it keeps it once this one has gone.
    const keepTyping = document.activeElement === inputRef.current
    setBusy(true)
    setError('')
    try {
      const res = editing
        ? await editSocialMessage(peerId, editing.id, text.trim())
        : await sendSocialMessage(peerId, text.trim(), replyTo?.id)
      applyMessage(res.message)
      if (editing) {
        // The edit is saved; whatever was being written before it comes back.
        setText((myId && readDraft(myId, peerId)?.text) || '')
      } else {
        setText('')
        if (myId) clearDraft(myId, peerId)
      }
      setEditing(null)
      setReplyTo(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ارسال پیام ناموفق بود')
    } finally {
      setBusy(false)
      if (keepTyping && document.activeElement !== inputRef.current) inputRef.current?.focus({ preventScroll: true })
    }
  }

  /**
   * Sends the chosen photos and videos one after another, in the order chosen, so they arrive together and the
   * chat shows them as one album (chatAlbums.ts). A reply goes with the first only (a reply stands on its own).
   * One that cannot go is skipped and named; the rest still go.
   */
  async function sendMedia(files: File[], cropped = false) {
    if (!peerId || upload || files.length === 0) return
    const only = files[0]
    if (!cropped && files.length === 1 && only.type.startsWith('image/') && only.type !== 'image/gif') {
      setCropping(only)
      return
    }
    setUploadError('')
    const chosen = files.slice(0, ALBUM_MAX)
    const failures: string[] = []
    let answering = replyTo?.id
    for (const [i, file] of chosen.entries()) {
      const video = file.type.startsWith('video/')
      setUpload({ video, progress: 0, at: i + 1, of: chosen.length })
      try {
        const prepared = await prepareMedia(file)
        const res = await sendSocialMedia(peerId, prepared, answering, (progress) =>
          setUpload({ video, progress, at: i + 1, of: chosen.length }),
        )
        if (res.message.media) rememberMediaUrl(res.message.media.id, prepared.blob)
        applyMessage(res.message)
        if (answering) {
          answering = undefined
          setReplyTo(null)
          keepDraft(text, null)
        }
      } catch (e) {
        failures.push(e instanceof Error ? e.message : 'ارسال فایل ناموفق بود')
      }
    }
    setUpload(null)
    if (failures.length) {
      const skipped = files.length > ALBUM_MAX ? ` (بیش از ${ALBUM_MAX.toLocaleString('fa-IR')} تا فرستاده نشد)` : ''
      setUploadError(
        chosen.length === 1
          ? failures[0]
          : `${failures.length.toLocaleString('fa-IR')} از ${chosen.length.toLocaleString('fa-IR')} فرستاده نشد: ${failures[0]}${skipped}`,
      )
    } else if (files.length > ALBUM_MAX) {
      setUploadError(`هر بار حداکثر ${ALBUM_MAX.toLocaleString('fa-IR')} عکس و ویدیو؛ بقیه فرستاده نشد`)
    }
  }

  /**
   * Sends documents one after another (a photo or video chosen this way goes as one). A reply goes with the
   * first. One that cannot go is skipped and named.
   */
  async function sendDocuments(files: File[]) {
    if (!peerId || upload || files.length === 0) return
    const media = files.filter((f) => f.type.startsWith('image/') || f.type.startsWith('video/'))
    const documents = files.filter((f) => !media.includes(f)).slice(0, ALBUM_MAX)
    setUploadError('')
    const failures: string[] = []
    let answering = replyTo?.id
    for (const [i, file] of documents.entries()) {
      setUpload({ video: false, file: true, progress: 0, at: i + 1, of: documents.length })
      try {
        const res = await sendSocialFile(peerId, file, answering, (progress) =>
          setUpload({ video: false, file: true, progress, at: i + 1, of: documents.length }),
        )
        applyMessage(res.message)
        if (answering) {
          answering = undefined
          setReplyTo(null)
          keepDraft(text, null)
        }
      } catch (e) {
        failures.push(`${file.name}: ${e instanceof Error ? e.message : 'فرستاده نشد'}`)
      }
    }
    setUpload(null)
    if (failures.length) setUploadError(failures.join('، '))
    if (media.length) sendMedia(media)
  }

  /** Sends a recorded voice message (a reply when one is being written); throws so the review can keep it. */
  async function sendVoice(draft: VoiceDraft) {
    if (!peerId) return
    setUploadError('')
    const res = await sendSocialVoice(peerId, draft, replyTo?.id)
    if (res.message.voice) rememberMediaUrl(res.message.voice.id, draft.blob)
    applyMessage(res.message)
    if (replyTo) {
      setReplyTo(null)
      keepDraft(text, null)
    }
  }

  async function respondCard(msg: SocialMessage, status: 'accepted' | 'declined') {
    if (!msg.card) return
    setBusy(true)
    setError('')
    try {
      const card = msg.card
      if (card.kind === 'collab_proposal') {
        await updateProposalStatus(card.refId, status)
      } else if (card.kind === 'project_invite' && card.projectId) {
        await respondProjectInvite(card.projectId, card.refId, status)
      } else if (card.kind === 'join_request' && card.projectId) {
        await respondJoinRequest(card.projectId, card.refId, status)
      }
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'پاسخ ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  // Whether I have muted this chat: shown beside the name. It is one of my settings in the chat list, read when
  // the chat opens and again after the options change it.
  const [muted, setMuted] = useState(false)
  const readMuted = useCallback(() => {
    fetchSocialThreads()
      .then((list) => setMuted(Boolean(list.threads.find((t) => t.peer.id === peerId)?.muted)))
      .catch(() => undefined)
  }, [peerId])
  useEffect(() => {
    if (onScreen) readMuted()
  }, [onScreen, readMuted])

  async function openOptions(anchor: HTMLElement) {
    try {
      const list = await fetchSocialThreads()
      const mine = list.threads.find((t) => t.peer.id === peerId)
      setOptions({
        anchor,
        pinned: Boolean(mine?.pinnedAt),
        muted: Boolean(mine?.muted),
        canPinMore: list.canPinMore !== false,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری گزینه‌ها ناموفق بود')
    }
  }

  const dozOffered = !loading && peerOnline && !blocked

  if (authChecking) {
    return (
      <div className="skills-page">
        <div className="app-shell">
          <p className="empty">در حال بررسی ورود…</p>
        </div>
      </div>
    )
  }

  if (!user) return <Navigate to="/skills" replace />
  if (vsComputer) return <Navigate to={requestedGame ? `/play/${peerId}/${requestedGame}` : '/fun'} replace />

  return (
    <div className={`skills-page social-chat-page${searching ? ' searching' : ''}`} ref={pageRef}>
      {showViewport && <ViewportReadout composeSelector=".social-chat-page .social-compose" />}
      {/* Three floating pieces with no bar behind them: the options, the person (name and when they were last
          here), and back. The chat scrolls under them. */}
      <div className="social-chat-head">
        {vsComputer ? (
          <span className="round-btn-spacer" aria-hidden />
        ) : (
          <OptionsButton label="گزینه‌های گفتگو" disabled={!peer} onOpen={openOptions} />
        )}
        <div className="social-chat-peer">
          {/* The person's picture at the capsule's right end. */}
          {peer && (
            <span className="social-chat-avatar">
              <PresenceAvatar userId={peer.id} avatar={peer.avatar || null} size="sm" />
            </span>
          )}
          {/* Games, for someone who is online: a controller at the capsule's left end. It offers the two games
              (or puts the open board away), and is ringed when a game is waiting for my move. */}
          {dozOffered && (
            <button
              ref={gamesButton}
              type="button"
              className={`doz-chip${myGameTurn ? ' my-turn' : ''}`}
              aria-haspopup="menu"
              onClick={(e) => setGamePicker(e.currentTarget)}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden>
                <path
                  d="M7.5 6.5h9a5.5 5.5 0 010 11c-1.6 0-3-.7-4-1.8h-1c-1 1.1-2.4 1.8-4 1.8a5.5 5.5 0 010-11z"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path d="M7.5 10v4M5.5 12h4M15.3 10.8h.01M17.6 13.2h.01" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="sr-only">{myGameTurn ? `بازی · نوبت تو در ${myGameTurns.toLocaleString('fa-IR')} بازی` : 'بازی'}</span>
              {myGameTurn && (
                <span className="game-page-badge" aria-hidden>
                  {Math.min(myGameTurns, 99).toLocaleString('fa-IR')}
                </span>
              )}
            </button>
          )}
          {peer && (
            <>
              <strong>
                {peer.name}
                {muted && (
                  <span className="social-thread-mark" role="img" aria-label="بی‌صدا">
                    🔕
                  </span>
                )}
              </strong>
              {peerActivity ? (
                // In place of "online" while they type or record; read out as it changes.
                <span className="presence-line online activity" role="status">
                  {peerActivity === 'recording' ? (
                    <>
                      {/* Recording a voice message: a mic before the words, pulsing while they record
                          (product owner, 2026-11-23: here, not under the picture). */}
                      <svg
                        className="peer-recording-mic"
                        viewBox="0 0 24 24"
                        width="12"
                        height="12"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        aria-hidden
                      >
                        <rect x="9" y="3" width="6" height="11" rx="3" />
                        <path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21" strokeLinecap="round" />
                      </svg>
                      در حال ضبط صدا…
                    </>
                  ) : (
                    'در حال نوشتن…'
                  )}
                </span>
              ) : vsComputer ? (
                // The computer is always here; what matters is how hard it plays (chosen on the games page).
                <span className="presence-line online">سطح {botLevelLabel(user?.botLevel)}</span>
              ) : peerOnline ? (
                <span className="presence-line online">آنلاین</span>
              ) : peerLastSeen ? (
                <span className="presence-line">{formatLastSeen(peerLastSeen)}</span>
              ) : (
                peer.skillName && <span>{peer.skillName}</span>
              )}
            </>
          )}
        </div>
        <BackButton
          label={vsComputer ? 'بازگشت به بازی‌ها' : 'بازگشت به گفتگوها'}
          onClick={() => navigate(vsComputer ? '/fun' : '/social')}
        />
      </div>

      {/* The games, offered under the games button; the one picked opens its board. */}
      {gamePicker && (
        <MessageMenu
          anchor={gamePicker}
          mine={false}
          plain
          gap={OPTIONS_MENU_GAP_PX}
          narrow
          label="انتخاب بازی"
          actions={GAMES.map(({ kind, name }) => ({
            label: name,
            // A dot marks a game that is waiting for my move.
            dot: myTurnIn(kind),
            run: () => openGame(kind),
          }))}
          onClose={() => setGamePicker(null)}
        />
      )}

      {searching && peer && (
        <ChatSearch
          peerId={peer.id}
          peerName={peer.name}
          myUserId={user.id}
          onClose={() => setSearching(false)}
          onPick={(messageId) => {
            setSearching(false)
            void jumpToMessage(messageId)
          }}
        />
      )}

      {options && peer && (
        <ThreadMenu
          peer={peer}
          pinned={options.pinned}
          muted={options.muted}
          canPinMore={options.canPinMore}
          anchor={options.anchor}
          gap={OPTIONS_MENU_GAP_PX}
          plain
          onClose={() => setOptions(null)}
          onError={setError}
          onSearch={() => setSearching(true)}
          onDone={(deleted) => {
            setOptions(null)
            // The chat is gone from my list: back to the list it was in.
            if (deleted) navigate('/social')
            else readMuted()
          }}
        />
      )}

      <div className="social-chat-body" ref={setList}>
        {error && <p className="error-text">{error}</p>}
        {vsComputer ? null : loading ? (
          <p className="empty">در حال بارگذاری…</p>
        ) : blocked ? (
          <div className="chat-empty chat-blocked">
            <strong>{blocked === 'me' ? `${peer?.name || 'این کاربر'} را مسدود کرده‌ای` : 'این گفتگو در دسترس نیست'}</strong>
            <p>
              {blocked === 'me'
                ? 'پیام‌ها، مهارت‌ها و پروژه‌هایش پنهان است و نمی‌تواند به تو پیام بدهد. با رفع مسدودی همه‌چیز برمی‌گردد.'
                : 'فعلاً نمی‌توانی در این گفتگو پیام بفرستی.'}
            </p>
            {blocked === 'me' && peer && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={unblocking}
                onClick={async () => {
                  setUnblocking(true)
                  try {
                    await unblockUser(peer.id)
                    await load()
                  } catch (e) {
                    setError(e instanceof Error ? e.message : 'انجام نشد')
                  } finally {
                    setUnblocking(false)
                  }
                }}
              >
                {unblocking ? '…' : 'رفع مسدودی'}
              </button>
            )}
          </div>
        ) : chatMessages.length === 0 && !peerTyping ? (
          // Nothing said yet: an invitation to play, and under it the app's controller as a big button that opens
          // the games.
          <div className="chat-empty">
            <strong>می‌توانید با هم بازی کنید</strong>
            <p>
              {peerOnline
                ? 'روی دستهٔ بازی بزن و یکی از بازی‌ها را انتخاب کن، یا اولین پیام را بفرست.'
                : `وقتی ${peer?.name || 'طرف مقابل'} آنلاین شد می‌توانید بازی کنید. فعلاً اولین پیام را بفرست.`}
            </p>
            <button
              type="button"
              className="chat-empty-play"
              aria-label="بازی کردن با هم"
              aria-haspopup="dialog"
              disabled={!peerOnline}
              onClick={(e) => setGamePicker(e.currentTarget)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                <path
                  d="M7.5 6.5h9a5.5 5.5 0 010 11c-1.6 0-3-.7-4-1.8h-1c-1 1.1-2.4 1.8-4 1.8a5.5 5.5 0 010-11z"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path d="M7.5 10v4M5.5 12h4M15.3 10.8h.01M17.6 13.2h.01" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </div>
        ) : (
          <>
            {hasOlder && <div ref={olderRef} className="list-end" aria-hidden />}
            {loadingOlder && <p className="social-older-loading">در حال بارگذاری پیام‌های قبلی…</p>}
            <ChatMessageList
              messages={chatMessages}
              replyTargets={replyTargets}
              myUserId={user.id}
              peerName={peer?.name || ''}
              busy={busy}
              peerTyping={peerTyping}
              dividerId={reading.dividerId}
              isUnread={reading.isUnread}
              peerReadAt={readAt.peer}
              onReply={startReply}
              onEdit={startEdit}
              onDelete={removeOwn}
              onReport={setReporting}
              onReact={react}
              onRespondCard={respondCard}
            />
          </>
        )}
      </div>

      {/* Fixed above the message box, and there only for unread messages: it shows how many wait below and
          goes to the first of them. Just being scrolled up in the chat does not bring it. */}
      {!loading && !vsComputer && reading.showJump && reading.unreadCount > 0 && (
        <button
          type="button"
          className="social-jump"
          onClick={reading.jump}
          aria-label={`${reading.unreadCount.toLocaleString('fa-IR')} پیام خوانده‌نشده؛ برو به اولین`}
        >
          <span dir="ltr">{Math.min(reading.unreadCount, MAX_JUMP_COUNT).toLocaleString('fa-IR')}+</span>
        </button>
      )}

      {reporting && peer && (
        <ReportSheet
          person={peer}
          messageId={reporting.id}
          onClose={() => setReporting(null)}
          onDone={(didBlock) => {
            setReporting(null)
            if (didBlock) load()
          }}
        />
      )}

      <form
        ref={composeRef}
        // No message box while a block stands (kept in the page, so its measurements carry on after an unblock).
        style={blocked || vsComputer ? { display: 'none' } : undefined}
        className="social-compose"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        {(upload || uploadError) && (
          <div className={`social-compose-context social-upload${uploadError ? ' failed' : ''}`} role="status">
            <div>
              <strong>
                {uploadError
                  ? 'فرستاده نشد'
                  : `در حال ارسال ${upload?.file ? 'فایل' : upload?.video ? 'ویدیو' : 'عکس'}${upload && upload.of > 1 ? ` ${upload.at.toLocaleString('fa-IR')} از ${upload.of.toLocaleString('fa-IR')}` : ''}… ${Math.round((upload?.progress || 0) * 100).toLocaleString('fa-IR')}٪`}
              </strong>
              {uploadError ? (
                <span>{uploadError}</span>
              ) : (
                <span className="social-upload-bar" aria-hidden>
                  <i style={{ width: `${Math.round((upload?.progress || 0) * 100)}%` }} />
                </span>
              )}
            </div>
            {uploadError && (
              <button type="button" aria-label="بستن" onClick={() => setUploadError('')}>
                <span aria-hidden>×</span>
              </button>
            )}
          </div>
        )}
        {(replyTo || editing) && (
          <div className="social-compose-context">
            <div>
              <strong>
                {editing
                  ? 'ویرایش پیام'
                  : `پاسخ به ${replyTo?.fromUserId === user.id ? 'خودت' : peer?.name || ''}`}
              </strong>
              <span>{replyPreview(editing || replyTo || undefined)}</span>
            </div>
            <button type="button" aria-label="انصراف" onClick={cancelCompose}>
              <span aria-hidden>×</span>
            </button>
          </div>
        )}
        {/* First in the row, to the right of the message box: one round spot that is the mic while the box is
            empty and flips over to the send button when something is typed, so the box never changes width
            (product owner, 2026-11-21). Holding the mic records, as in Belavo. */}
        <VoiceCompose
          showSend={canSend || Boolean(editing)}
          sendKey={
            <button
              className="social-send"
              type="submit"
              disabled={busy || !canSend}
              aria-label={editing ? 'ذخیره' : 'ارسال'}
              // Tapping send must not take the focus from the message box: that closes the keyboard after every
              // message (product owner, 2026-11-23). Stopping the press's default keeps it in the box.
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M3.5 12L20 4.5 14.5 20l-3-6.5L3.5 12z" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M11.5 13.5L20 4.5" strokeLinecap="round" />
              </svg>
            </button>
          }
          send={sendVoice}
          onError={setUploadError}
          onActiveChange={setVoiceActive}
          onRecordingChange={vsComputer ? undefined : setRecordingVoice}
          onStart={() => inputRef.current?.blur()}
        />
        <input
          ref={inputRef}
          hidden={voiceActive}
          className="skill-input"
          placeholder="پیام بنویس…"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            keepDraft(e.target.value, replyTo)
            // Lets the other person see "typing"; sent at most once every two seconds.
            if (e.target.value && !editing) sendTyping(peerId)
          }}
          maxLength={1000}
        />
        {/* Last in the row, so it sits to the left of the message box. Not while changing a message. */}
        {/* The +: straight to the phone's own picker (on an iPhone: Photo Library, Take Photo, Choose File), one
            menu rather than ours and then the phone's (product owner, 2026-11-21). A website cannot skip the
            phone's menu, so it is the only one. Photos and videos go as photos and videos (one photo through the
            cropper); documents chosen with Choose File go as files. */}
        {!editing && !voiceActive && (
          <span className="attach-anchor">
            <button
              type="button"
              className="social-attach"
              aria-label="فرستادن عکس، ویدیو یا فایل"
              disabled={Boolean(upload)}
              onClick={() => fileRef.current?.click()}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M12 5v14M5 12h14" strokeLinecap="round" />
              </svg>
            </button>
            {/* The phone opens its menu beside the element that asked for the file. This one is an invisible dot a
                little above the +, so the menu comes up there instead of over the + (product owner, 2026-11-21). */}
            <input
              ref={fileRef}
              className="attach-input"
              type="file"
              tabIndex={-1}
              aria-hidden
              accept={`image/*,video/*,${DOCUMENT_ACCEPT}`}
              multiple
              onChange={(e) => {
                const files = [...(e.target.files || [])]
                // Cleared, so choosing the same files again still counts as a change.
                e.target.value = ''
                sendDocuments(files)
              }}
            />
          </span>
        )}
        {cropping && (
          <ImageCrop
            file={cropping}
            mode="free"
            confirmLabel="ارسال"
            onDone={(file) => {
              setCropping(null)
              sendMedia([file], true)
            }}
            onCancel={() => setCropping(null)}
          />
        )}
      </form>
    </div>
  )
}
