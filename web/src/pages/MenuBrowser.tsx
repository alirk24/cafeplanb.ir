import { useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import CafeIcon from '../components/CafeIcon'
import { menuPhotoUrl } from '../api'
import type { MenuItem, Order } from '../types'
import './MenuBrowser.css'

const tiles = ['قهوه گرم','قهوه سرد','چای و دمنوش','غذا','نوشیدنی گرم','نوشیدنی سرد','شیک','کیک و دسر']
function group(m: MenuItem) {
  if (m.department === 'kitchen' || m.category.includes('برگر')) return 3
  if (/^(چای|دمنوش)/.test(m.name.trim())) return 2
  if (m.category === 'فیلتر کافی') return 0
  if (m.category === 'شیک و نوشیدنی') return m.name.startsWith('شیک') ? 6 : 5
  return tiles.indexOf(m.category)
}
function normalize(s: string) {
  return s.toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/آ/g,'ا')
    .replace(/[\s\u200c\u064b-\u065f]+/g,'').replace(/لاته/g,'لته')
}
const aliases: Record<string,string> = {
  tea:'چای', coffee:'قهوه', latte:'لته', icedlatte:'ایسلته', hotchocolate:'هاتچاکلت',
  espresso:'اسپرسو', mocha:'موکا', cake:'کیک', shake:'شیک', burger:'برگر', cappuccino:'کاپوچینو',
}
function Picture({item}: {item: MenuItem}) {
  const [broken, setBroken] = useState('')
  if (item.photo && broken !== item.photo) return <img src={menuPhotoUrl(item.photo)} alt="" loading="lazy"
    onError={() => setBroken(item.photo!)} />
  return <span className={'pb-tile t'+group(item)}><CafeIcon name="cup" /></span>
}
function readFavorites(key: string): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(ids) ? ids.filter(x => typeof x === 'string') : []
  } catch { return [] }
}
type Props = {
  menu: MenuItem[], popular: string[], seat: number | null, loading: boolean, waiting: number,
  clubLabel: string, cartCount: number, qtyOf(id: string): number, capOf(item: MenuItem): number,
  setQty(item: MenuItem, qty: number): void, sheetOpen: boolean, christmasTheme: boolean,
  userId?: string, ordersActive: boolean, orders: Order[], openCart(): void, children: ReactNode
}
export default function MenuBrowser({menu,popular,seat,loading,waiting,clubLabel,cartCount,qtyOf,capOf,
  setQty,sheetOpen,christmasTheme,userId,ordersActive,orders,openCart,children}: Props) {
  const [view, setView] = useState('home')
  const [query, setQuery] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const key = 'planb-favorites-' + (userId || 'guest')
  const [saved, setSaved] = useState<Record<string,string[]>>({})
  const favorites = saved[key] ?? readFavorites(key)
  function toggle(id: string) {
    const next = favorites.includes(id) ? favorites.filter(x => x !== id) : [...favorites,id]
    setSaved({...saved,[key]:next})
    try { localStorage.setItem(key,JSON.stringify(next)) } catch { /* session only */ }
  }
  function show(next: string) {
    setView(next)
    setQuery('')
    window.scrollTo(0,0)
    if (next === 'search') input.current?.focus({preventScroll:true})
  }
  const home = view === 'home'
  const search = normalize(query)
  const term = aliases[search] || search
  const available = (m: MenuItem) => !m.category.includes('به زودی') && capOf(m) > 0
  const byId = new Map(menu.map(m => [m.id,m]))
  const best = popular.map(id => byId.get(id)).filter((m): m is MenuItem => !!m && available(m))
  const repeat = orders.filter(o => o.status === 'done').flatMap(o => o.items)
    .map(line => byId.get(line.id)).find(m => m && available(m))
  const list = home ? (best.length ? best : menu.filter(available)).slice(0,8) : menu.filter(m => {
    if (view === 'favorites') return favorites.includes(m.id)
    if (view !== 'search' && view !== 'all') return tiles[group(m)] === view
    return !search || [m.name,m.category,m.desc,tiles[group(m)]].some(s => s && normalize(s).includes(term))
  })
  const title = home ? (best.length ? 'محبوب‌های پلن بی' : 'منوی پلن بی') :
    view === 'favorites' ? 'علاقه‌مندی‌ها' : search ? 'نتیجهٔ جست‌وجو' : view === 'all' || view === 'search' ? 'همهٔ منو' : view
  const price = (m:MenuItem) => <small>{m.price.toLocaleString('fa-IR')} تومان</small>
  return <div className="pb" dir="rtl">
    <header>
      <Link className="pb-logo" to="/skills" aria-label="باشگاه پلن بی" />
      {seat && <span><CafeIcon name="chair" />صندلی {seat.toLocaleString('fa-IR')}</span>}
      <button className="pb-cart" onClick={openCart}><CafeIcon name="bag" />سبد خرید
        {!!cartCount && <b>{cartCount.toLocaleString('fa-IR')}</b>}{ordersActive && !cartCount && ' •'}</button>
    </header>
    <main>
      <section className={'pb-hero'+(home ? '' : ' compact')}>
        {home && <h1>امروز چی میل داری؟</h1>}
        <label><CafeIcon name="search" /><input type="search" ref={input} aria-label="جست‌وجو در منو"
          placeholder="جستجو در منو" value={query} onFocus={() => { if(view !== 'search') show('search') }}
          onChange={e => {setView('search'); setQuery(e.target.value)}} /></label>
        {!home && <button onClick={() => show('home')}>منو <CafeIcon name="arrow" /></button>}
      </section>
      {children}
      {home && <nav className="pb-tiles" aria-label="دسته‌بندی منو">
        {tiles.map((name,i) => <button key={name} onClick={() => show(name)}>
          <span className={'pb-tile t'+i} />{name}</button>)}
      </nav>}
      {home && repeat && <section className="pb-again">
        <div><Picture item={repeat}/></div>
        <strong>دوباره {repeat.name}؟{price(repeat)}</strong>
        <button disabled={qtyOf(repeat.id)>=capOf(repeat)} onClick={() => {
          setQty(repeat,qtyOf(repeat.id)+1)
          openCart()
        }}><CafeIcon name="refresh" />سفارش دوباره</button>
      </section>}
      <div className="pb-title">
        <h2>{home && <CafeIcon name="flame" />}{title}</h2>
        {home ? <button onClick={() => show('all')}>همه <CafeIcon name="arrow" /></button> :
          <small aria-live="polite">{list.length.toLocaleString('fa-IR')} آیتم</small>}
      </div>
      {loading ? <p>در حال بارگذاری منو…</p> : !list.length && <p>{view === 'favorites' ?
        'برای ذخیره، روی قلب کنار عکس بزنید.' : 'آیتمی پیدا نشد.'}</p>}
      <div className="pb-grid">
        {list.map(m => {
          const q = qtyOf(m.id)
          return <article key={m.id}>
            <div className="pb-photo"><Picture item={m}/>
              <button aria-label={'علاقه‌مندی '+m.name} aria-pressed={favorites.includes(m.id)}
                onClick={() => toggle(m.id)}><CafeIcon name="heart"/></button>
            </div>
            <div className="pb-info">
              <div><h3>{m.name}</h3>{price(m)}</div>
              {!q && available(m) && <button className="pb-add" aria-label={'افزودن '+m.name}
                onClick={() => setQty(m,1)}><CafeIcon name="plus"/></button>}
            </div>
            {!home && m.desc && <p>{m.desc}</p>}
            {!available(m) && !q && <small>{m.category.includes('به زودی') ? 'به زودی' : 'ناموجود'}</small>}
            {q>0 && <div className="pb-step">
              <button disabled={q>=capOf(m)} onClick={() => setQty(m,q+1)} aria-label={'افزودن '+m.name}><CafeIcon name="plus"/></button>
              {q.toLocaleString('fa-IR')}
              <button onClick={() => setQty(m,q-1)} aria-label={'کم کردن '+m.name}><CafeIcon name="minus"/></button>
            </div>}
          </article>
        })}
      </div>
      <footer><Link to="/social" state={{fromMenuButton:true}}>{clubLabel} {waiting>0 && waiting.toLocaleString('fa-IR')}</Link>
        {christmasTheme && ' 🎄'}</footer>
    </main>
    {!sheetOpen && <nav className="pb-nav" aria-label="منوی اصلی">
      <button aria-pressed={home} onClick={() => show('home')}><CafeIcon name="cup"/>منو</button>
      <button aria-pressed={view==='search'} onClick={() => show('search')}><CafeIcon name="search"/>جستجو</button>
      <button aria-pressed={view==='favorites'} onClick={() => show('favorites')}><CafeIcon name="heart"/>علاقه‌مندی‌ها</button>
      <Link to="/profile"><CafeIcon name="person"/>پروفایل{waiting>0 && <b>{waiting.toLocaleString('fa-IR')}</b>}</Link>
    </nav>}
  </div>
}
