import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useAdminAccess } from '../components/AdminAccess'
import type { DayStat } from '../types'
import { formatPrice } from '../utils'

const calendar = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
})
const compact = new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 })
const charts = [
  { key: 'revenue', label: 'درآمد روزانه', color: '#e85a2a' },
  { key: 'profit', label: 'سود روزانه', color: 'var(--ok)' },
  { key: 'orders', label: 'تعداد سفارش روزانه', color: 'var(--navy)' },
] as const

const hourLabel = (hour: number, minutes = '۰۰') => hour.toLocaleString('fa-IR', { minimumIntegerDigits: 2 }) + ':' + minutes
const shifts = [
  { name: 'صبح', first: 7, last: 14, color: '#e8a021' },
  { name: 'عصر', first: 15, last: 23, color: '#528be8' },
]

function Details({ row }: { row: DayStat }) {
  return (
    <div className="day-details" dir="rtl">
      <strong>{calendar.format(Date.parse(row.date))} {row.hour !== undefined && hourLabel(row.hour)}</strong>
      {row.revenue !== undefined && <div>درآمد {formatPrice(row.revenue)}</div>}
      {row.cost !== undefined && <div>مواد اولیه {formatPrice(row.cost)}</div>}
      {row.expenses !== undefined && <div>سایر هزینه‌ها {formatPrice(row.expenses)}</div>}
      {row.profit !== undefined && <strong>سود {formatPrice(row.profit)}</strong>}
      <div>{row.orders.toLocaleString('fa-IR')} سفارش</div>
      {row.incomplete ? <small>اطلاعات بهای مواد ناقص است</small> :
        row.estimated && <small>بهای مواد برآوردی است</small>}
    </div>
  )
}

export default function DailyCharts({ series, hourly }: { series: DayStat[]; hourly: boolean }) {
  const limit = useAdminAccess().staff?.access?.days
  const [days, setDays] = useState(0)
  // Only the plotted hours change. The summaries still include the entire Tehran day.
  const period = days && !hourly ? series.slice(-days) : series
  const rows = period.filter(row => !hourly || (row.hour !== undefined && row.hour >= shifts[0].first && row.hour < 24)).map(row => ({
    ...row, label: row.hour === undefined ? calendar.format(Date.parse(row.date)) : hourLabel(row.hour),
  }))
  if (!rows.length) return null
  const incomplete = period.some(row => row.incomplete)
  const estimated = period.some(row => row.estimated)
  return (
    <section className="daily-charts" aria-label="نمودارهای حسابداری">
      <div className="daily-range">
        {hourly ? <strong>امروز به تفکیک ساعت</strong> : <div role="group" aria-label="بازه نمودارها">
          {([0, 30, 7] as const).filter(n => !limit || n < limit).map(n => (
            <button key={n} type="button" className={'btn btn-sm ' + (days === n ? 'btn-primary' : 'btn-ghost')}
              aria-pressed={days === n} onClick={() => setDays(n)}>
              {n ? n.toLocaleString('fa-IR') + ' روز اخیر' : limit ? limit.toLocaleString('fa-IR') + ' روز اخیر' : 'کل تاریخچه'}
            </button>
          ))}
        </div>}
        <span className="muted-line">{hourly ? calendar.format(Date.parse(rows[0].date)) : rows[0].label + ' تا ' + rows[rows.length - 1].label}</span>
      </div>
      {charts.filter(chart => rows[0][chart.key] !== undefined).map(({ key, label, color }) => {
        const total = period.reduce((sum, row) => sum + row[key], 0)
        const formatTotal = (n: number) => key === 'orders' ? n.toLocaleString('fa-IR') + ' سفارش' : formatPrice(n)
        return (
          <div key={key} className="chart-block">
            <h3>{hourly ? label.replace('روزانه', 'ساعتی') : label}<span>{hourly && 'کل روز · '}{formatTotal(total)}</span></h3>
            {key === 'profit' && <div className="muted-line day-note">
              درآمد منهای بهای مواد مصرفی و سایر هزینه‌های ثبت‌شده در همان {hourly ? 'ساعت' : 'روز'}
              {incomplete ? <div>بهای مواد بعضی سفارش‌ها ناقص است و سود ممکن است بیشتر از مقدار واقعی باشد.</div> :
                estimated && <div>بهای مواد بعضی سفارش‌ها برآوردی است.</div>}
            </div>}
            {hourly && <div className="shift-totals" dir="ltr">
              {shifts.map(shift => {
                const subtotal = rows.reduce((sum, row) =>
                  row.hour !== undefined && row.hour >= shift.first && row.hour <= shift.last ? sum + row[key] : sum, 0)
                return <div key={shift.name} dir="rtl"
                  style={{ borderColor: shift.color, backgroundColor: shift.color + '20' }}>
                  <span>{shift.name} · {hourLabel(shift.first)} تا {hourLabel(shift.last, '۵۹')}</span>
                  <strong className={subtotal < 0 ? 'shift-loss' : undefined}>{formatTotal(subtotal)}</strong>
                </div>
              })}
            </div>}
            <div dir="ltr" style={{ height: 240, width: '100%' }}>
              <ResponsiveContainer>
                <BarChart data={rows} margin={{ right: 12, top: 10 }} maxBarSize={48} barCategoryGap={rows.length > 60 ? 0 : '15%'}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="rgba(var(--ink-rgb), 0.12)" />
                  {hourly && shifts.map(shift => (
                    <ReferenceArea key={shift.name} x1={hourLabel(shift.first)} x2={hourLabel(shift.last)}
                      fill={shift.color} fillOpacity={0.18} stroke="none" pointerEvents="none" />
                  ))}
                  <XAxis dataKey="label" minTickGap={20} interval="preserveStartEnd" tick={{ fill: 'var(--navy)', fontSize: 11 }} />
                  <YAxis allowDecimals={false} tickFormatter={n => compact.format(n)} width={72}
                    tick={{ fill: 'var(--navy)', fontSize: 11 }} />
                  <Tooltip cursor={{ fill: 'rgba(var(--ink-rgb), 0.09)' }} content={({ active, payload }) =>
                    active && payload?.[0]?.payload ? <Details row={payload[0].payload} /> : null} />
                  {key === 'profit' && <ReferenceLine y={0} stroke="var(--navy-muted)" />}
                  <Bar dataKey={key} name={label} fill={color} isAnimationActive={false}
                    shape={props => {
                      const { x, y, width, height } = props
                      return <rect x={x} y={Math.min(y, y + height)} width={width} height={Math.abs(height)}
                        fill={height < 0 ? 'var(--danger)' : color} />
                    }} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )
      })}
    </section>
  )
}
