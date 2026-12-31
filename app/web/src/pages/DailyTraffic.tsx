import { useLayoutEffect, useRef, useState } from 'react'
import { formatBytes, type SubscriptionSource } from '../lib/subscriptions'

type Reading = { upload: number; download: number; intervals: number }

function aggregate(entries: Reading[]) {
  return entries.reduce((sum, entry) => ({
    upload: sum.upload + entry.upload,
    download: sum.download + entry.download,
    intervals: sum.intervals + entry.intervals,
  }), { upload: 0, download: 0, intervals: 0 })
}

function total(entry?: Reading) {
  return entry?.intervals ? formatBytes(entry.upload + entry.download) : '—'
}

export function DailyTraffic({ sources, now }: { sources: SubscriptionSource[]; now: number }) {
  const [range, setRange] = useState(7)
  const [selection, setSelection] = useState('')
  const [filter, setFilter] = useState('')
  const source = sources.find(item => String(item.id) === filter)
  const visible = source ? [source] : sources
  const days = Array.from({ length: 30 }, (_, index) => {
    const day = new Date(now + 28800000 - (29 - index) * 86400000).toISOString().slice(0, 10)
    const entries = visible.map(item => item.daily_traffic?.find(entry => entry.day === day)).filter(entry => entry !== undefined)
    return { day, ...aggregate(entries) }
  })
  const chart = days.slice(-range)
  const today = days[29]!
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollLeft = scroll.current.scrollWidth
  }, [range])
  const selected = chart.find(item => item.day === selection) ?? today
  const peak = Math.max(1, ...chart.map(item => item.upload + item.download))
  const summaries = [today, days[28], aggregate(days.slice(-7)), aggregate(days)]
  const details = visible.map(item => ({ item, reading: item.daily_traffic?.find(entry => entry.day === selected.day) }))
  return <section id="subscriptions-traffic-panel" role="tabpanel" aria-labelledby="subscriptions-traffic-tab" className="glass rounded-3xl p-4 text-xs text-fg sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-base font-semibold">每日流量</h2>
      <select aria-label="按订阅源筛选" className="max-w-full truncate rounded-xl border border-line/20 bg-card px-3 py-2" value={source?.id ?? ''} onChange={event => setFilter(event.target.value)}>
        <option value="">全部订阅源</option>
        {sources.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </div>
    <dl className="my-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {['今日', '昨日', '近 7 天', '近 30 天'].map((label, index) => <div key={label} className="rounded-2xl bg-line/5 p-3">
        <dt className="text-fg/60">{label}</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{total(summaries[index])}</dd>
      </div>)}
    </dl>
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2"><span className="size-2 rounded-full bg-teal-600" />下载<span className="ml-1 size-2 rounded-full bg-orange-500" />上传</div>
      <div>{[7, 30].map(count => <button key={count} type="button" aria-pressed={range === count} className="rounded-lg px-3 py-2 aria-pressed:bg-line/15" onClick={() => setRange(count)}>{count} 天</button>)}</div>
    </div>
    <div ref={scroll} className="mt-3 overflow-x-auto">
      <div className="flex" style={{ minWidth: range * 26 }}>
        {chart.map((entry) => <button key={entry.day} type="button" aria-pressed={entry === selected} aria-label={entry.day + ' ' + total(entry)} title={entry.day + ' · ' + total(entry)} onClick={() => setSelection(entry === today ? '' : entry.day)} className="min-w-0 flex-1 rounded-xl py-2 text-[10px] text-fg/65 hover:bg-line/5 aria-pressed:bg-line/10 aria-pressed:text-fg">
          <span className="mx-auto flex h-32 w-1/2 max-w-12 flex-col justify-end overflow-hidden rounded-md bg-line/5">
            {entry.intervals ? <>
              <span className="bg-orange-500" style={{ height: entry.upload / peak * 100 + '%' }} />
              <span className="bg-teal-600" style={{ height: entry.download / peak * 100 + '%', minHeight: entry.upload ? 0 : 2 }} />
            </> : '—'}
          </span>
          <span className="mt-2 block">{entry === today ? '今' : range === 7 ? entry.day.slice(5).replace('-', '/') : entry.day.slice(-2)}</span>
        </button>)}
      </div>
    </div>
    <div className="mt-5 flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{selected.day} · {total(selected)}</h3>
      {selected.intervals > 0 && <span>下载 {formatBytes(selected.download)} · 上传 {formatBytes(selected.upload)}</span>}
    </div>
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-72 text-right tabular-nums">
        <thead className="text-fg/55"><tr><th className="py-2 text-left">订阅源</th><th>下载</th><th>上传</th><th>合计</th></tr></thead>
        <tbody>{details.map(({ item, reading }) => <tr className="border-t border-line/10" key={item.id}>
          <th className="max-w-32 break-all py-3 text-left font-medium">{item.name}</th>
          {reading?.intervals ? <><td>{formatBytes(reading.download)}</td><td>{formatBytes(reading.upload)}</td><td>{total(reading)}</td></> : <td colSpan={3} className="text-fg/55">{reading ? '已记录基线' : '暂无数据'}</td>}
        </tr>)}</tbody>
      </table>
    </div>
    <p className="mt-3 text-[11px] leading-relaxed text-fg/60">按北京时间统计。首次拉取用量只记基线，之后按累计差额估算，跨日计入拉取当天，累计回落按重置后用量计算。— 表示没有可比较的数据，汇总仅含已统计部分。</p>
  </section>
}
