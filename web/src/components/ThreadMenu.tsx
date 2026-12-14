import { useState } from 'react'
import { createPortal } from 'react-dom'
import { blockUser, deleteSocialThread, muteSocialThread, pinSocialThread } from '../api'
import MessageMenu, { type MenuAction } from './MessageMenu'
import { BlockSheet, ReportSheet } from './Safety'

type Props = {
  peer: { id: string; name: string }
  pinned: boolean
  muted: boolean
  /** False once three chats are pinned: "pin" is then not offered until one is unpinned. */
  canPinMore: boolean
  /** What the menu opens from: a row of the chat list, or the options button inside a chat. */
  anchor: HTMLElement
  gap?: number
  /** Opened from a button, not from the chat's own row: the menu alone, with no focus on the button. */
  plain?: boolean
  /** Closed with nothing done. */
  onClose: () => void
  /** An action went through; `deleted` when the chat is gone from this member's list. */
  onDone: (deleted: boolean) => void
  onError: (message: string) => void
  /** Inside a chat: offers searching it (the menu then closes). */
  onSearch?: () => void
}

/**
 * A chat's own actions (pin, mute, report, block, delete), wherever they are opened from. Delete asks first, in a
 * sheet with a box to delete it for the other person too. They appear
 * in the same focus menu as a message's; a delete is then asked about in a sheet before anything is removed.
 */
export default function ThreadMenu({
  peer,
  pinned,
  muted,
  canPinMore,
  anchor,
  gap,
  plain,
  onClose,
  onDone,
  onError,
  onSearch,
}: Props) {
  // One "حذف" (product owner, 2026-11-22): its dialog has a box to delete it for the other person too.
  const [confirm, setConfirm] = useState(false)
  const [forBoth, setForBoth] = useState(false)
  const [acting, setActing] = useState(false)
  // Report and block (product owner, 2026-11-22) open their own sheets.
  const [safety, setSafety] = useState<'report' | 'block' | null>(null)

  async function act(work: () => Promise<unknown>, deleted = false) {
    setActing(true)
    try {
      await work()
      onDone(deleted)
    } catch (e) {
      onError(e instanceof Error ? e.message : 'انجام نشد')
      onClose()
    }
  }

  if (safety === 'report') {
    // A block made with the report takes the chat off the list, as a block does.
    return <ReportSheet person={peer} onClose={onClose} onDone={(blocked) => onDone(blocked)} />
  }
  if (safety === 'block') {
    return (
      <BlockSheet
        person={peer}
        busy={acting}
        onClose={onClose}
        onConfirm={() => act(() => blockUser(peer.id), true)}
      />
    )
  }

  if (confirm) {
    return createPortal(
      <>
        <div className="sheet-backdrop" onClick={() => !acting && onClose()} />
        <div className="sheet thread-actions" role="dialog" aria-modal aria-label={`گفتگو با ${peer.name}`}>
          <h2>گفتگو با {peer.name} حذف شود؟</h2>
          <p>
            {forBoth
              ? `همهٔ پیام‌های این گفتگو برای تو و ${peer.name} پاک می‌شود و قابل برگشت نیست.`
              : `گفتگو از فهرست تو می‌رود و پیام‌هایش برای تو پاک می‌شود؛ ${peer.name} همچنان آن‌ها را دارد.`}
          </p>
          <label className="safety-block-too">
            <input type="checkbox" checked={forBoth} disabled={acting} onChange={(e) => setForBoth(e.target.checked)} />
            <span>برای {peer.name} هم حذف شود</span>
          </label>
          <button
            type="button"
            className="btn btn-danger"
            disabled={acting}
            onClick={() => act(() => deleteSocialThread(peer.id, forBoth ? 'both' : 'me'), true)}
          >
            {acting ? '…' : 'حذف'}
          </button>
          <button type="button" className="btn btn-ghost" disabled={acting} onClick={onClose}>
            انصراف
          </button>
        </div>
      </>,
      document.body,
    )
  }

  // Every action but search keeps the menu open: it is this component, not the menu, that knows when the work
  // is over. Search only hands over to the chat, so the menu closes with it.
  const actions: MenuAction[] = [
    ...(onSearch ? [{ label: 'جستجو در گفتگو', disabled: acting, run: onSearch }] : []),
    ...(pinned || canPinMore
      ? [
          {
            label: pinned ? 'برداشتن سنجاق' : 'سنجاق کردن',
            keepOpen: true,
            disabled: acting,
            run: () => act(() => pinSocialThread(peer.id, !pinned)),
          },
        ]
      : []),
    {
      label: muted ? 'صدادار کردن' : 'بی‌صدا کردن',
      keepOpen: true,
      disabled: acting,
      run: () => act(() => muteSocialThread(peer.id, !muted)),
    },
    { label: 'گزارش', keepOpen: true, disabled: acting, run: () => setSafety('report') },
    { label: 'مسدود کردن', destructive: true, keepOpen: true, disabled: acting, run: () => setSafety('block') },
    { label: 'حذف', destructive: true, keepOpen: true, disabled: acting, run: () => setConfirm(true) },
  ]

  return (
    <MessageMenu
      anchor={anchor}
      mine
      gap={gap}
      plain={plain}
      label={`گفتگو با ${peer.name}`}
      actions={actions}
      onClose={() => !acting && onClose()}
    />
  )
}
