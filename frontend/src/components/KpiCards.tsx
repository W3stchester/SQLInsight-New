import { Activity, ClipboardList, Crosshair, ScanLine } from 'lucide-react'
import type { ReactNode } from 'react'
import { Area, AreaChart, ResponsiveContainer } from 'recharts'
import type { ReviewFilter, StatsResponse } from '../types'
import { thousands } from '../lib/format'
import { Card, Skeleton } from './ui'

interface KpiProps {
  stats: StatsResponse | null
  onQuickReviewFilter?: (review: ReviewFilter) => void
}

export default function KpiCards({ stats, onQuickReviewFilter }: KpiProps) {
  if (!stats) {
    return (
      <div className="space-y-3.5">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="p-[18px]">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-3 h-8 w-20" />
              <Skeleton className="mt-4 h-9 w-full" />
            </Card>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="px-4 py-3">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="mt-2 h-6 w-12" />
            </Card>
          ))}
        </div>
      </div>
    )
  }

  const spark = stats.timeseries.map((t) => ({
    a: t.attacks,
    n: t.normal,
    total: t.attacks + t.normal,
  }))

  const rm = stats.review_metrics ?? {
    unreviewed: stats.totals.requests,
    reviewed: 0,
    tp: 0,
    tn: 0,
    fp: 0,
    fn: 0,
    accuracy: null,
    precision: null,
    recall: null,
    f1: null,
    fpr: null,
  }

  const reviewCards: Array<{
    key: ReviewFilter
    code: string
    label: string
    value: number
    sub: string
    tone: 'good' | 'bad'
  }> = [
    { key: 'tp', code: 'TP', label: 'True Positive', value: rm.tp, sub: 'Attack → Attack', tone: 'good' },
    { key: 'tn', code: 'TN', label: 'True Negative', value: rm.tn, sub: 'Normal → Normal', tone: 'good' },
    { key: 'fp', code: 'FP', label: 'False Positive', value: rm.fp, sub: 'Normal → Attack', tone: 'bad' },
    { key: 'fn', code: 'FN', label: 'False Negative', value: rm.fn, sub: 'Attack → Normal', tone: 'bad' },
  ]

  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          icon={<ScanLine className="h-4 w-4 text-[#38bdf8]" />}
          valueColor="text-[#7dd3fc]"
          label="Requests Scanned"
          value={thousands(stats.totals.requests)}
          sub={`${thousands(stats.totals.normal)} normal - ${thousands(stats.totals.attacks)} flagged`}
          spark={spark}
          sparkKey="total"
          sparkColor="#38bdf8"
          gradId="spark-analyzed"
        />
        <Kpi
          icon={<Crosshair className="h-4 w-4 text-[#f43f5e]" />}
          valueColor="text-[#fda4af]"
          label="Attacks Detected"
          value={thousands(stats.totals.attacks)}
          sub={`${thousands(stats.last_24h.attacks)} in last 24h`}
          spark={spark}
          sparkKey="a"
          sparkColor="#f43f5e"
          gradId="spark-flagged"
        />
        <Kpi
          icon={<Activity className="h-4 w-4 text-[#f59e0b]" />}
          valueColor="text-[#fcd34d]"
          label="Attack Rate"
          value={`${stats.totals.attack_rate.toFixed(1)}%`}
          sub="of all inspected traffic"
          spark={spark}
          sparkKey="a"
          sparkColor="#f59e0b"
          gradId="spark-rate"
        />
        <Kpi
          icon={<ClipboardList className="h-4 w-4 text-[#94a3b8]" />}
          valueColor="text-[#f1f5f9]"
          label="Unreviewed Events"
          value={thousands(rm.unreviewed)}
          sub={`${thousands(rm.reviewed)} reviewed / labeled`}
          spark={spark}
          sparkKey="n"
          sparkColor="#64748b"
          gradId="spark-unreviewed"
          onClick={onQuickReviewFilter ? () => onQuickReviewFilter('unreviewed') : undefined}
        />
      </div>

      {/* Live Confusion Matrix from reviewed / labeled events */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {reviewCards.map((c) => {
          const border =
            c.tone === 'good'
              ? 'border-[rgba(16,185,129,0.22)] hover:border-[rgba(16,185,129,0.45)]'
              : 'border-[rgba(244,63,94,0.22)] hover:border-[rgba(244,63,94,0.45)]'
          const numColor = c.tone === 'good' ? 'text-[#6ee7b7]' : 'text-[#fda4af]'
          const Tag = onQuickReviewFilter ? 'button' : 'div'
          return (
            <Tag
              key={c.key}
              {...(onQuickReviewFilter ? { type: 'button', onClick: () => onQuickReviewFilter(c.key) } : {})}
              className={`rounded-[10px] border bg-[#12161f] px-4 py-3 text-left transition ${border} ${onQuickReviewFilter ? 'cursor-pointer' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#cbd5e1]">
                  {c.code} <span className="font-normal text-[#8b95a7]">- {c.label}</span>
                </span>
              </div>
              <div className={`mt-1.5 font-mono text-[22px] font-bold leading-none tabular-nums ${numColor}`}>
                {thousands(c.value)}
              </div>
              <div className="mt-1 text-[11px] text-[#647084]">{c.sub}</div>
            </Tag>
          )
        })}
      </div>

      {rm.reviewed > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-md border border-[rgba(148,163,184,0.12)] bg-[#12161f] px-3.5 py-2 text-[11.5px] text-[#8b95a7]">
          <span className="font-semibold text-[#cbd5e1]">
            Labeled metrics ({thousands(rm.reviewed)} events):
          </span>
          <span>Precision: <strong className="font-mono text-[#f1f5f9]">{rm.precision !== null ? `${rm.precision.toFixed(1)}%` : '—'}</strong></span>
          <span>Recall: <strong className="font-mono text-[#f1f5f9]">{rm.recall !== null ? `${rm.recall.toFixed(1)}%` : '—'}</strong></span>
          <span>F1: <strong className="font-mono text-[#7dd3fc]">{rm.f1 !== null ? `${rm.f1.toFixed(1)}%` : '—'}</strong></span>
          <span>FPR: <strong className="font-mono text-[#6ee7b7]">{rm.fpr !== null ? `${rm.fpr.toFixed(1)}%` : '—'}</strong></span>
        </div>
      )}
    </div>
  )
}

function Kpi({
  icon,
  valueColor,
  label,
  value,
  sub,
  spark,
  sparkKey,
  sparkColor,
  gradId,
  onClick,
}: {
  icon: ReactNode
  valueColor: string
  label: string
  value: string
  sub: string
  spark: Array<Record<string, number>>
  sparkKey: string
  sparkColor: string
  gradId: string
  onClick?: () => void
}) {
  return (
    <Card
      hover
      className={`flex flex-col justify-between p-[18px] ${onClick ? 'cursor-pointer' : ''}`}
    >
      <div onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') onClick() } : undefined}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-[#cbd5e1]">{label}</h3>
          {icon}
        </div>
        <div
          className={`mt-2.5 text-[28px] font-bold leading-[1.08] tracking-[-0.035em] tabular-nums ${valueColor}`}
        >
          {value}
        </div>
        <div className="mt-1 text-[12px] text-[#8b95a7]">{sub}</div>
      </div>

      {/* Sparkline */}
      <div className="mt-3.5 h-10">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={spark} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={sparkColor} stopOpacity={0.35} />
                <stop offset="100%" stopColor={sparkColor} stopOpacity={0} />
              </linearGradient>
            </defs>
            <Area
              type="monotone"
              dataKey={sparkKey}
              stroke={sparkColor}
              strokeWidth={1.75}
              fill={`url(#${gradId})`}
              isAnimationActive={false}
              dot={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}
