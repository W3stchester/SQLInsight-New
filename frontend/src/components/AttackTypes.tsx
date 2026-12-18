import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { ShieldAlert } from 'lucide-react'
import type { ByType } from '../types'
import { Card, EmptyState, SectionHeader, Skeleton } from './ui'

// Sql-AiStudio chart palette: sky, indigo, amber, rose, emerald, slate
const PALETTE = [
  '#38bdf8',
  '#818cf8',
  '#f59e0b',
  '#f43f5e',
  '#10b981',
  '#64748b',
  '#60a5fa',
  '#fb7185',
]

interface SliceTooltip {
  name: string
  value: number
  payload: { type: string; count: number }
}

export default function AttackTypes({
  data,
}: {
  data: ByType[] | null
}) {
  const total = data?.reduce((s, d) => s + d.count, 0) ?? 0

  return (
    <section id="attacks" className="h-full">
      <Card className="flex h-full flex-col p-5">
        <SectionHeader
          eyebrow="Breakdown"
          title="Attack Types"
          subtitle="Distribution of detected injection techniques."
        />

        {!data ? (
          <Skeleton className="h-64 w-full" />
        ) : data.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="h-7 w-7" />}
            title="No attacks detected yet"
            hint="Detected techniques will appear here."
          />
        ) : (
          <div className="flex flex-1 flex-col items-center gap-3.5 sm:flex-row">
            {/* Donut */}
            <div className="relative h-40 w-40 shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data}
                    dataKey="count"
                    nameKey="type"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={70}
                    paddingAngle={2}
                    stroke="none"
                    animationDuration={500}
                  >
                    {data.map((_, i) => (
                      <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null
                      const p = payload[0] as unknown as SliceTooltip
                      const pct = total ? ((p.value / total) * 100).toFixed(1) : '0'
                      return (
                        <div className="rounded-md border border-[rgba(148,163,184,0.24)] bg-[#151b26] px-2.5 py-1.5 text-[11.5px] shadow-lg">
                          <div className="font-semibold text-[#f1f5f9]">
                            {p.payload.type}
                          </div>
                          <div className="font-mono text-[#8b95a7]">
                            {p.value} events · {pct}%
                          </div>
                        </div>
                      )
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono text-2xl font-bold tabular-nums text-[#f1f5f9]">
                  {total}
                </span>
                <span className="text-[10.5px] uppercase tracking-[0.04em] text-[#647084]">
                  attacks
                </span>
              </div>
            </div>

            {/* Legend */}
            <div className="flex w-full min-w-0 flex-col gap-2">
              {data.map((d, i) => {
                const pct = total ? (d.count / total) * 100 : 0
                return (
                  <div key={d.type} className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-[2px]"
                      style={{ backgroundColor: PALETTE[i % PALETTE.length] }}
                    />
                    <span className="min-w-0 flex-1 text-[12px] leading-tight text-[#cbd5e1]">
                      {d.type}
                    </span>
                    <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-[#647084]">
                      {pct.toFixed(0)}%
                    </span>
                    <span className="w-6 shrink-0 text-right font-mono text-[12.5px] font-semibold tabular-nums text-[#f1f5f9]">
                      {d.count}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </Card>
    </section>
  )
}
