import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  adminCreateMenuItem,
  adminDeleteMenuItem,
  adminRemoveMenuPhoto,
  adminReorderMenu,
  adminSetMenuPhoto,
  adminUpdateMenuItem,
  fetchAdminMenu,
  menuPhotoUrl,
  type MenuItemInput,
} from '../api'
import type { MenuItem } from '../types'
import { formatPrice } from '../utils'
import { useAdminAccess } from '../components/AdminAccess'
import ImageCrop from '../components/ImageCrop'

/** The category picker's choice for typing a category that does not exist yet. */
const NEW_CATEGORY = '__new__'
const ALL = 'همه'

type Draft = { category: string; newCategory: string; name: string; price: string; desc: string }

/** The photo the form will save with the item: a new cropped one, or taking the current one off. */
type PhotoChange = { file: File; url: string } | 'remove' | null

function draftOf(item: MenuItem): Draft {
  return { category: item.category, newCategory: '', name: item.name, price: String(item.price), desc: item.desc }
}

/** The categories in the order the menu shows them: the order they first appear in. */
function categoriesOf(menu: MenuItem[]) {
  return [...new Set(menu.map((m) => m.category))]
}

/** `list` with the items at `a` and `b` swapped. */
function swapped<T>(list: T[], a: number, b: number) {
  const next = list.slice()
  ;[next[a], next[b]] = [next[b], next[a]]
  return next
}

/** The menu with `item` one place up (-1) or down (1) among its own category's items; null at the end. */
function withItemMoved(menu: MenuItem[], item: MenuItem, step: -1 | 1) {
  const siblings = menu.filter((m) => m.category === item.category)
  const neighbour = siblings[siblings.indexOf(item) + step]
  if (!neighbour) return null
  return swapped(menu, menu.indexOf(item), menu.indexOf(neighbour))
}

/** The menu with `category` one place earlier (-1) or later (1) among the categories; null at the end. */
function withCategoryMoved(menu: MenuItem[], category: string, step: -1 | 1) {
  const categories = categoriesOf(menu)
  const at = categories.indexOf(category)
  if (!categories[at + step]) return null
  return swapped(categories, at, at + step).flatMap((c) => menu.filter((m) => m.category === c))
}

/**
 * Staff: the café's menu. One form adds an item or, after "ویرایش", changes the one picked; its category is
 * picked from the ones in use, or typed when it is a new one. The list below can be narrowed to one category.
 * The categories, and the items within each, are put in order with up and down buttons; the customer menu
 * shows them in that order.
 */
export default function AdminMenuPage() {
  // A barista or storekeeper sees the menu; changing it is the owner's and the manager's (menu.edit).
  const editable = useAdminAccess().can('menu.edit')
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [filter, setFilter] = useState(ALL)
  const categories = useMemo(() => categoriesOf(menu), [menu])
  const emptyDraft = useCallback(
    (): Draft => ({
      // A new item starts in the category being looked at, or the first one.
      category: filter !== ALL ? filter : categories[0] ?? NEW_CATEGORY,
      newCategory: '',
      name: '',
      price: '',
      desc: '',
    }),
    [filter, categories],
  )
  const [draft, setDraft] = useState<Draft | null>(null)
  const shownDraft = draft ?? emptyDraft()
  const [photoChange, setPhotoChangeState] = useState<PhotoChange>(null)
  const [cropping, setCropping] = useState<File | null>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  // The current photo of the item being edited, and what the form shows: the new one, none, or the current one.
  const currentPhoto = editId ? menu.find((m) => m.id === editId)?.photo ?? null : null
  const shownPhoto =
    photoChange === 'remove' ? null : photoChange ? photoChange.url : currentPhoto ? menuPhotoUrl(currentPhoto) : null

  /** Sets the photo change, letting go of the previous preview's memory. */
  function setPhotoChange(next: PhotoChange) {
    setPhotoChangeState((previous) => {
      if (previous && previous !== 'remove') URL.revokeObjectURL(previous.url)
      return next
    })
  }

  const load = useCallback(async () => {
    try {
      setMenu((await fetchAdminMenu()).menu)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'بارگذاری منو ناموفق بود')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  function reset() {
    setEditId(null)
    setDraft(null)
    setPhotoChange(null)
    setError('')
  }

  function inputOf(d: Draft): MenuItemInput {
    return {
      category: (d.category === NEW_CATEGORY ? d.newCategory : d.category).trim(),
      name: d.name.trim(),
      price: Number(d.price),
      desc: d.desc.trim(),
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const input = inputOf(shownDraft)
      const id = editId ? (await adminUpdateMenuItem(editId, input)).item.id : (await adminCreateMenuItem(input)).item.id
      // The photo goes after the item: a new item has no id before it is saved.
      if (photoChange === 'remove') {
        if (currentPhoto) await adminRemoveMenuPhoto(id)
      } else if (photoChange) {
        await adminSetMenuPhoto(id, photoChange.file)
      }
      reset()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ذخیره ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function remove(item: MenuItem) {
    if (!confirm(`«${item.name}» از منو حذف شود؟ سفارش‌های قبلی نام و قیمتش را نگه می‌دارند.`)) return
    setBusy(true)
    try {
      await adminDeleteMenuItem(item.id)
      if (editId === item.id) reset()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حذف ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  // A move shows at once and is then saved; if saving fails, the menu is read again as the server has it.
  async function reorder(next: MenuItem[] | null) {
    if (!next) return
    setMenu(next)
    setBusy(true)
    try {
      setMenu((await adminReorderMenu(next.map((m) => m.id))).menu)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'جابه‌جایی ناموفق بود')
      await load()
    } finally {
      setBusy(false)
    }
  }

  const set = (patch: Partial<Draft>) => setDraft({ ...shownDraft, ...patch })
  const shown = filter === ALL ? menu : menu.filter((m) => m.category === filter)

  return (
    <div className="campaigns-page">
      {!editable && <p className="inventory-sample-note">فقط مشاهده؛ تغییر منو با مدیر کافه است.</p>}
      {editable && (
      <form className="campaign-form" onSubmit={save}>
        <h2>{editId ? 'ویرایش آیتم' : 'آیتم جدید'}</h2>
        <label>
          <span>دسته</span>
          <select
            className="skill-input"
            value={shownDraft.category}
            onChange={(e) => set({ category: e.target.value })}
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
            <option value={NEW_CATEGORY}>+ دستهٔ جدید…</option>
          </select>
        </label>
        {shownDraft.category === NEW_CATEGORY && (
          <label>
            <span>نام دستهٔ جدید</span>
            <input
              className="skill-input"
              value={shownDraft.newCategory}
              onChange={(e) => set({ newCategory: e.target.value })}
              maxLength={30}
              placeholder="مثلاً صبحانه"
              required
            />
          </label>
        )}
        <label>
          <span>نام آیتم</span>
          <input
            className="skill-input"
            value={shownDraft.name}
            onChange={(e) => set({ name: e.target.value })}
            maxLength={60}
            placeholder="مثلاً لته"
            required
          />
        </label>
        <label>
          <span>قیمت (تومان)</span>
          <input
            className="skill-input"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={shownDraft.price}
            onChange={(e) => set({ price: e.target.value })}
            dir="ltr"
            required
          />
        </label>
        <div className="admin-menu-photo-field">
          <span>عکس</span>
          <div className="admin-menu-photo-row">
            {shownPhoto ? (
              <img className="admin-menu-thumb" src={shownPhoto} alt="" />
            ) : (
              <span className="admin-menu-thumb empty">بدون عکس</span>
            )}
            <div className="admin-menu-photo-actions">
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => photoInput.current?.click()}>
                {shownPhoto ? 'عوض کردن عکس' : 'انتخاب عکس'}
              </button>
              {shownPhoto && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => setPhotoChange(currentPhoto ? 'remove' : null)}
                >
                  حذف عکس
                </button>
              )}
              {photoChange && <small className="admin-menu-photo-note">با «ذخیره» ثبت می‌شود</small>}
            </div>
          </div>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              if (!file.type.startsWith('image/') || file.type === 'image/gif') {
                setError('فقط عکس می‌شود گذاشت')
                return
              }
              setCropping(file)
            }}
          />
          {cropping && (
            <ImageCrop
              file={cropping}
              mode="square"
              confirmLabel="تایید"
              onDone={(file) => {
                setCropping(null)
                setPhotoChange({ file, url: URL.createObjectURL(file) })
              }}
              onCancel={() => setCropping(null)}
            />
          )}
        </div>
        <label>
          <span>توضیح (اختیاری)</span>
          <input
            className="skill-input"
            value={shownDraft.desc}
            onChange={(e) => set({ desc: e.target.value })}
            maxLength={120}
          />
        </label>
        {error && <p className="error-text">{error}</p>}
        <div className="proposal-actions">
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? '…' : editId ? 'ذخیره تغییرات' : 'افزودن به منو'}
          </button>
          {editId && (
            <button className="btn btn-ghost" type="button" disabled={busy} onClick={reset}>
              انصراف
            </button>
          )}
        </div>
      </form>
      )}

      {loading ? (
        <p className="empty">در حال بارگذاری…</p>
      ) : (
        <>
          {editable && (
          <section className="campaign-form admin-menu-order">
            <h2>ترتیب دسته‌ها</h2>
            <ol>
              {categories.map((c, i) => (
                <li key={c}>
                  <span>{c}</span>
                  <MoveButtons
                    busy={busy}
                    first={i === 0}
                    last={i === categories.length - 1}
                    what={`دستهٔ ${c}`}
                    onMove={(step) => reorder(withCategoryMoved(menu, c, step))}
                  />
                </li>
              ))}
            </ol>
          </section>
          )}
          <div className="cats admin-menu-cats">
            {[ALL, ...categories].map((c) => (
              <button
                key={c}
                type="button"
                className={`cat-btn${filter === c ? ' active' : ''}`}
                onClick={() => setFilter(c)}
              >
                {c === ALL ? `${ALL} (${menu.length.toLocaleString('fa-IR')})` : c}
              </button>
            ))}
          </div>
          <div className="campaign-list">
            {shown.map((item) => {
              const siblings = menu.filter((m) => m.category === item.category)
              return (
                <article key={item.id} className={`campaign-card admin-menu-item${editId === item.id ? ' editing' : ''}`}>
                  {item.photo ? (
                    <img className="admin-menu-thumb" src={menuPhotoUrl(item.photo)} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <span className="admin-menu-thumb empty">بدون عکس</span>
                  )}
                  <div className="admin-menu-item-body">
                  <header>
                    <strong>{item.name}</strong>
                    <span className="admin-menu-category">{item.category}</span>
                  </header>
                  <p>{formatPrice(item.price)}</p>
                  {item.desc && <p>{item.desc}</p>}
                  {editable && (
                  <div className="proposal-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => {
                        setEditId(item.id)
                        setDraft(draftOf(item))
                        setPhotoChange(null)
                        setError('')
                        window.scrollTo({ top: 0, behavior: 'smooth' })
                      }}
                    >
                      ویرایش
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => remove(item)}>
                      حذف
                    </button>
                    <MoveButtons
                      busy={busy}
                      first={siblings[0] === item}
                      last={siblings[siblings.length - 1] === item}
                      what={item.name}
                      onMove={(step) => reorder(withItemMoved(menu, item, step))}
                    />
                  </div>
                  )}
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

/** Up and down, for a category or an item; the one at either end has nothing to move past there. */
function MoveButtons({
  busy,
  first,
  last,
  what,
  onMove,
}: {
  busy: boolean
  first: boolean
  last: boolean
  what: string
  onMove: (step: -1 | 1) => void
}) {
  return (
    <span className="admin-menu-move">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={busy || first}
        aria-label={`${what} یک جا بالاتر`}
        onClick={() => onMove(-1)}
      >
        ↑
      </button>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={busy || last}
        aria-label={`${what} یک جا پایین‌تر`}
        onClick={() => onMove(1)}
      >
        ↓
      </button>
    </span>
  )
}
