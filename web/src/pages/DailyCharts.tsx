import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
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

function Details({ row }: { row: DayStat }) {
  return (
    <div className="day-details" dir="rtl">
      <strong>{calendar.format(Date.parse(row.date))}</strong>
      <div>درآمد {formatPrice(row.revenue)}</div>
      <div>مواد اولیه {formatPrice(row.cost)}</div>
      <div>سایر هزینه‌ها {formatPrice(row.expenses)}</div>
      <strong>سود {formatPrice(row.profit)}</strong>
      <div>{row.orders.toLocaleString('fa-IR')} سفارش</div>
      {row.incomplete ? <small>اطلاعات بهای مواد ناقص است</small> :
        row.estimated && <small>بهای مواد برآوردی است</small>}
    </div>
  )
}

export default function DailyCharts({ series }: { series: DayStat[] }) {
  const [days, setDays] = useState(0)
  const rows = (days ? series.slice(-days) : series).map(row => ({
    ...row, label: calendar.format(Date.parse(row.date)),
  }))
  if (!rows.length) return null
  const incomplete = rows.some(row => row.incomplete)
  const estimated = rows.some(row => row.estimated)
  return (
    <section className="daily-charts" aria-label="نمودارهای حسابداری">
      <div className="daily-range">
        <div role="group" aria-label="بازه نمودارها">
          {([0, 30, 7] as const).map(n => (
            <button key={n} type="button" className={'btn btn-sm ' + (days === n ? 'btn-primary' : 'btn-ghost')}
              aria-pressed={days === n} onClick={() => setDays(n)}>
              {n ? n.toLocaleString('fa-IR') + ' روز اخیر' : 'کل تاریخچه'}
            </button>
          ))}
        </div>
        <span className="muted-line">{rows[0].label} تا {rows[rows.length - 1].label}</span>
      </div>
      {charts.map(({ key, label, color }) => {
        const total = rows.reduce((sum, row) => sum + row[key], 0)
        return (
          <div key={key} className="chart-block">
            <h3>{label}<span>{key === 'orders' ? total.toLocaleString('fa-IR') + ' سفارش' : formatPrice(total)}</span></h3>
            {key === 'profit' && <div className="muted-line day-note">
              درآمد منهای بهای مواد مصرفی و سایر هزینه‌های ثبت‌شده در همان روز
              {incomplete ? <div>بهای مواد بعضی سفارش‌ها ناقص است و سود ممکن است بیشتر از مقدار واقعی باشد.</div> :
                estimated && <div>بهای مواد بعضی سفارش‌ها برآوردی است.</div>}
            </div>}
            <div dir="ltr" style={{ height: 240, width: '100%' }}>
              <ResponsiveContainer>
                <BarChart data={rows} margin={{ right: 12, top: 10 }} maxBarSize={48} barCategoryGap={rows.length > 60 ? 0 : '15%'}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="rgba(var(--ink-rgb), 0.12)" />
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
