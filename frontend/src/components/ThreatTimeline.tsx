import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatHourInTimeZone, getTimeZoneDisplayName } from '../lib/format'
import { useTimeZone } from '../lib/timezone'
import type { TimeseriesBucket } from '../types'
import { Card, SectionHeader, Skeleton } from './ui'

interface TooltipPayload {
  name: string
  value: number
  color: string
  dataKey: string
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean
  payload?: TooltipPayload[]
  label?: string
}) {
  if (!active || !payload || payload.length === 0) return null
  return (
    <div className="rounded-md border border-[rgba(148,163,184,0.24)] bg-[#151b26] px-2.5 py-2 shadow-lg">
      <div className="mb-1 font-mono text-[11px] font-semibold text-[#cbd5e1]">
        {label}
      </div>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2 text-[11.5px]">
          <span
            className="h-2 w-2 rounded-sm"
            style={{ backgroundColor: p.color }}
          />
          <span className="text-[#8b95a7]">{p.name}</span>
          <span className="ml-auto font-mono font-semibold tabular-nums text-[#f1f5f9]">
            {p.value}
          </span>
        </div>
      ))}
    </div>
  )
}

export default function ThreatTimeline({
  timeseries,
}: {
  timeseries: TimeseriesBucket[] | null
}) {
  const { timeZone } = useTimeZone()
  const chartData = timeseries
    ? timeseries.map((t) => ({
        ...t,
        localHour: formatHourInTimeZone(t.bucket, timeZone),
      }))
    : null

  return (
    <section id="timeline" className="h-full scroll-mt-20">
      <Card className="flex h-full flex-col p-5">
        <SectionHeader
          eyebrow={`Last 24 hours - ${getTimeZoneDisplayName(timeZone)}`}
          title="Threat Timeline"
          subtitle="Hourly volume of flagged attacks versus normal traffic."
          right={
            <div className="flex items-center gap-4 text-[12px]">
              <span className="inline-flex items-center gap-1.5 text-[#8b95a7]">
                <span className="h-2 w-2 rounded-sm bg-[#f43f5e]" />
                Attacks
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#8b95a7]">
                <span className="h-2 w-2 rounded-sm bg-[#38bdf8]" />
                Normal
              </span>
            </div>
          }
        />

        {!chartData ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <div className="h-64 w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="grad-normal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38bdf8" stopOpacity={0.38} />
                    <stop offset="100%" stopColor="#38bdf8" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="grad-attacks" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f43f5e" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#f43f5e" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="2 4"
                  stroke="rgba(148, 163, 184, 0.12)"
                  vertical={false}
                />
                <XAxis
                  dataKey="localHour"
                  tick={{ fill: '#647084', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  tickLine={false}
                  axisLine={{ stroke: 'rgba(148, 163, 184, 0.13)' }}
                  interval={3}
                />
                <YAxis
                  tick={{ fill: '#647084', fontSize: 10, fontFamily: 'JetBrains Mono' }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  width={40}
                />
                <Tooltip
                  content={<ChartTooltip />}
                  cursor={{ stroke: 'rgba(148, 163, 184, 0.4)', strokeDasharray: '3 3', strokeWidth: 1 }}
                />
                <Area
                  type="monotone"
                  dataKey="normal"
                  name="Normal"
                  stackId="1"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  fill="url(#grad-normal)"
                  isAnimationActive
                  animationDuration={500}
                />
                <Area
                  type="monotone"
                  dataKey="attacks"
                  name="Attacks"
                  stackId="1"
                  stroke="#f43f5e"
                  strokeWidth={2}
                  fill="url(#grad-attacks)"
                  isAnimationActive
                  animationDuration={500}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>
    </section>
  )
}
