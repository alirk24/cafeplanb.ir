import { useEffect, useMemo, useRef } from 'react'
import * as jalaali from 'jalaali-js'

const WEEKDAY = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه']
const MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
]

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_DAYS = 7
const ITEM_H = 44

type DayOption = {
  key: string
  label: string
  sub: string
  y: number
  m: number
  d: number
}

function buildDayOptions(): DayOption[] {
  const options: DayOption[] = []
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  for (let i = 0; i < MAX_DAYS; i += 1) {
    const d = new Date(start.getTime() + i * DAY_MS)
    const j = jalaali.toJalaali(d.getFullYear(), d.getMonth() + 1, d.getDate())
    options.push({
      key: `${j.jy}-${j.jm}-${j.jd}`,
      label: WEEKDAY[d.getDay()],
      sub: `${j.jd.toLocaleString('fa-IR')} ${MONTHS[j.jm - 1]}`,
      y: j.jy,
      m: j.jm,
      d: j.jd,
    })
  }
  return options
}

function parseIso(iso: string) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const j = jalaali.toJalaali(d.getFullYear(), d.getMonth() + 1, d.getDate())
  return `${j.jy}-${j.jm}-${j.jd}`
}

function toIso(day: DayOption) {
  const g = jalaali.toGregorian(day.y, day.m, day.d)
  return new Date(g.gy, g.gm - 1, g.gd, 12, 0, 0, 0).toISOString()
}

type Props = {
  value: string
  onChange: (iso: string) => void
  label?: string
}

export default function PersianDateTimeField({ value, onChange, label = 'روز ملاقات' }: Props) {
  const days = useMemo(() => buildDayOptions(), [])
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const selectedKey = parseIso(value) || days[0]?.key || ''
  const selectedIndex = Math.max(
    0,
    days.findIndex((d) => d.key === selectedKey),
  )
  const scrollerRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const ignoreScroll = useRef(false)
  const scrollTimer = useRef<number | null>(null)

  // مقدار اولیه روز را ست کن تا دکمه ارسال قفل نماند
  useEffect(() => {
    if (value || !days[0]) return
    onChangeRef.current(toIso(days[0]))
  }, [value, days])

  useEffect(() => {
    rootRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])

  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    ignoreScroll.current = true
    el.scrollTop = selectedIndex * ITEM_H
    const t = window.setTimeout(() => {
      ignoreScroll.current = false
    }, 100)
    return () => window.clearTimeout(t)
  }, [selectedIndex])

  function selectIndex(index: number) {
    const day = days[Math.max(0, Math.min(days.length - 1, index))]
    if (!day) return
    onChange(toIso(day))
  }

  function onScroll() {
    if (ignoreScroll.current) return
    const el = scrollerRef.current
    if (!el) return
    if (scrollTimer.current) window.clearTimeout(scrollTimer.current)
    scrollTimer.current = window.setTimeout(() => {
      const index = Math.round(el.scrollTop / ITEM_H)
      const clamped = Math.max(0, Math.min(days.length - 1, index))
      selectIndex(clamped)
      ignoreScroll.current = true
      el.scrollTo({ top: clamped * ITEM_H, behavior: 'smooth' })
      window.setTimeout(() => {
        ignoreScroll.current = false
      }, 140)
    }, 90)
  }

  return (
    <div className="skill-q persian-datetime" ref={rootRef}>
      <span>{label}</span>
      <div className="day-wheel" aria-label="انتخاب روز هفته">
        <div className="day-wheel-fade day-wheel-fade-top" aria-hidden />
        <div className="day-wheel-fade day-wheel-fade-bottom" aria-hidden />
        <div className="day-wheel-highlight" aria-hidden />
        <div
          ref={scrollerRef}
          className="day-wheel-scroller"
          onScroll={onScroll}
          role="listbox"
          tabIndex={0}
        >
          <div className="day-wheel-spacer" aria-hidden />
          {days.map((d, index) => {
            const active = d.key === selectedKey
            return (
              <button
                key={d.key}
                type="button"
                role="option"
                aria-selected={active}
                className={`day-wheel-item${active ? ' active' : ''}`}
                onClick={() => {
                  selectIndex(index)
                  scrollerRef.current?.scrollTo({ top: index * ITEM_H, behavior: 'smooth' })
                }}
              >
                <strong>{d.label}</strong>
                <span>{d.sub}</span>
              </button>
            )
          })}
          <div className="day-wheel-spacer" aria-hidden />
        </div>
      </div>
      <span className="persian-datetime-hint">اسکرول کن و روز ملاقات را از ۷ روز آینده انتخاب کن</span>
    </div>
  )
}
