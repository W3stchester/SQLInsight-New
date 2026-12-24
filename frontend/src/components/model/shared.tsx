import type { ConfusionMatrix, CurvePoint, ModelComparisonRow } from '../../types'
import { compactNumber } from '../../lib/format'

export const MODEL_COLORS: Record<string, string> = {
  logistic_regression: '#38bdf8',
  complement_nb: '#f59e0b',
  random_forest: '#10b981',
  xgboost: '#06b6d4',
  regex_baseline: '#f43f5e',
}

export const CATEGORY_LABELS: Record<string, string> = {
  url_encoding: 'URL encoding',
  inline_comment: 'Inline comment',
  mixed_case: 'Mixed case',
  hex_char_encoding: 'Hex / CHAR',
  whitespace_bypass: 'Whitespace',
  benign: 'Benign',
}

export const TOOLTIP_STYLE = {
  backgroundColor: '#0c1017',
  border: '1px solid rgba(148,163,184,0.25)',
  borderRadius: '6px',
  fontSize: '11px',
}

// Interpolate all model curves onto one shared x-axis (0..100%) for Recharts.
export function mergeCurves(models: ModelComparisonRow[], key: 'roc_curve' | 'pr_curve') {
  const xs = Array.from({ length: 26 }, (_, i) => i / 25)
  const sample = (pts: CurvePoint[], tx: number) => {
    if (!pts.length) return 0
    if (tx <= pts[0].x) return Number((pts[0].y * 100).toFixed(2))
    const last = pts[pts.length - 1]
    if (tx >= last.x) return Number((last.y * 100).toFixed(2))
    for (let i = 1; i < pts.length; i++) {
      if (tx <= pts[i].x) {
        const p = pts[i - 1], c = pts[i]
        const t = c.x > p.x ? (tx - p.x) / (c.x - p.x) : 0
        return Number(((p.y + t * (c.y - p.y)) * 100).toFixed(2))
      }
    }
    return Number((last.y * 100).toFixed(2))
  }
  return xs.map((x) => {
    const row: Record<string, number> = { x: Math.round(x * 100) }
    for (const m of models) row[m.id] = sample(m[key], x)
    return row
  })
}

export function Panel({ title, icon, right, subtitle, children }: {
  title: string; icon?: React.ReactNode; right?: string; subtitle?: string; children: React.ReactNode
}) {
  return (
    <div className="panel p-5">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold tracking-[-0.01em] text-[#f1f5f9]">
          {icon}
          <span>{title}</span>
        </div>
        {right && <span className="font-mono text-[11px] text-[#8b95a7]">{right}</span>}
      </div>
      {subtitle && <p className="mb-3.5 text-[12px] leading-relaxed text-[#8b95a7]">{subtitle}</p>}
      <div className={`scroll-thin overflow-x-auto ${subtitle ? '' : 'mt-3'}`}>{children}</div>
    </div>
  )
}

export function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />{label}
    </span>
  )
}

export function Metric({ label, value, accent = 'text-[#f1f5f9]' }: { label: string; value: string; accent?: string }) {
  return (
    <div className="flex flex-col justify-center rounded-md border border-[rgba(148,163,184,0.12)] bg-[#0c1017] px-3.5 py-3">
      <div className="text-[11px] font-medium text-[#8b95a7]">{label}</div>
      <div className={`mt-1 font-mono text-[19px] font-semibold leading-tight tabular-nums ${accent}`}>{value}</div>
    </div>
  )
}

export function Td({ children, strong, muted, tone }: {
  children: React.ReactNode; strong?: boolean; muted?: boolean; tone?: 'good' | 'bad'
}) {
  const cls = tone === 'good' ? 'text-[#6ee7b7]' : tone === 'bad' ? 'text-[#fda4af]' : strong ? 'font-semibold text-[#f1f5f9]' : muted ? 'text-[#8b95a7]' : 'text-[#cbd5e1]'
  return <td className={`px-3 py-3 text-right font-mono tabular-nums ${cls}`}>{children}</td>
}

export function ConfusionGrid({ cm }: { cm: ConfusionMatrix }) {
  const cells = [
    { label: 'TP', full: 'True Positive', value: cm.tp, sub: 'Attack → Attack', good: true },
    { label: 'TN', full: 'True Negative', value: cm.tn, sub: 'Normal → Normal', good: true },
    { label: 'FP', full: 'False Positive', value: cm.fp, sub: 'Normal → Attack', good: false },
    { label: 'FN', full: 'False Negative', value: cm.fn, sub: 'Attack → Normal', good: false },
  ]
  return (
    <div className="grid flex-1 grid-cols-2 gap-px overflow-hidden rounded-md border border-[rgba(148,163,184,0.12)] bg-[rgba(148,163,184,0.12)]">
      {cells.map((c) => (
        <div key={c.label} className="flex flex-col justify-center bg-[#0c1017] px-3.5 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-medium text-[#8b95a7]">{c.full}</span>
            <span className="font-mono text-[10px] text-[#647084]">{c.label}</span>
          </div>
          <div className={`mt-1 font-mono text-[20px] font-semibold leading-tight tabular-nums ${c.good ? 'text-[#6ee7b7]' : 'text-[#fda4af]'}`}>
            {compactNumber(c.value)}
          </div>
          <div className="mt-0.5 text-[10.5px] text-[#647084]">{c.sub}</div>
        </div>
      ))}
    </div>
  )
}
