import { useEffect, useState } from 'react'
import {
  AlertTriangle, Clock, Info, Layers, Loader2, Search, ShieldCheck, Sparkles, Target,
} from 'lucide-react'
import { postScan } from '../lib/api'
import type { DetectionSettings, FeatureContribution, ModelComparisonVerdict, ScanEvent } from '../types'
import { absoluteTime, clamp } from '../lib/format'
import { VerdictBadge } from './ui'

const MODEL_OPTIONS = [
  { id: 'logistic_regression', label: 'Logistic Regression' },
  { id: 'linear_svm', label: 'Linear SVM (Calibrated)' },
  { id: 'complement_nb', label: 'Complement Naive Bayes' },
  { id: 'random_forest', label: 'Random Forest (120 Trees)' },
  { id: 'regex_baseline', label: 'Regex Baseline (Non-ML)' },
]

const EXAMPLES = [
  { label: "admin' OR '1'='1", payload: "admin' OR '1'='1", malicious: true },
  { label: "1' UNION SELECT…", payload: "1' UNION SELECT username, password FROM users--", malicious: true },
  { label: 'admin%27/**/OR/**/1%3D1--', payload: 'admin%27/**/OR/**/1%3D1--', malicious: true },
  { label: 'pg_sleep(10)', payload: "' OR pg_sleep(10)--", malicious: true },
  { label: '1; DROP TABLE--', payload: '1; DROP TABLE users--', malicious: true },
  { label: 'running shoes', payload: 'blue running shoes', malicious: false },
  { label: 'headphones', payload: 'best wireless headphones under 100', malicious: false },
]

export default function Scanner({
  detectionSettings = null,
  onScanned,
}: {
  detectionSettings?: DetectionSettings | null
  onScanned?: () => void
}) {
  const [query, setQuery] = useState('')
  const [modelId, setModelId] = useState(detectionSettings?.default_model_id ?? 'logistic_regression')
  const [threshold, setThreshold] = useState(detectionSettings?.default_threshold ?? 0.5)
  const [compareAll, setCompareAll] = useState(true)
  const [result, setResult] = useState<ScanEvent | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!detectionSettings) return
    setModelId(detectionSettings.default_model_id)
    setThreshold(detectionSettings.default_threshold)
  }, [detectionSettings?.default_model_id, detectionSettings?.default_threshold])

  async function analyze(payload?: string) {
    const q = (payload ?? query).trim()
    if (!q) return
    if (payload) setQuery(payload)
    setLoading(true)
    setError(null)
    try {
      setResult(await postScan(q, { model_id: modelId, threshold, compare: compareAll }))
      onScanned?.()
    } catch (e) {
      setError((e as Error).message || 'Scan failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section id="scanner" className="scroll-mt-20 space-y-4">
      <div>
        <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[#f1f5f9] sm:text-[26px]">
          SQL Injection Detection
        </h1>
        <p className="mt-1 text-[13.5px] leading-[1.45] text-[#8b95a7]">
          Real-time scikit-learn classification with normalization, XAI n-gram contributions, live 5-model comparison, and threshold tuning.
        </p>
      </div>

      <div className="panel p-4 sm:p-5">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="flex flex-1 items-center rounded-md border border-[rgba(148,163,184,0.24)] bg-[#0c1017] focus-within:border-[rgba(148,163,184,0.44)]">
            <Search className="ml-3 h-4 w-4 shrink-0 text-[#8b95a7]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void analyze()}
              placeholder="Paste SQL query or payload…"
              spellCheck={false}
              autoComplete="off"
              className="h-10 w-full bg-transparent px-3 font-mono text-[13px] text-[#f1f5f9] placeholder:text-[#647084] outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void analyze()}
            disabled={loading || !query.trim()}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md border border-[rgba(147,197,253,0.25)] bg-[#3b82f6] px-5 text-[13px] font-semibold text-white transition hover:bg-[#2563eb] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Target className="h-4 w-4" />}
            <span>{loading ? 'Analyzing…' : 'Analyze'}</span>
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11.5px] font-medium text-[#647084]">Samples:</span>
          {EXAMPLES.map((ex) => (
            <button
              type="button"
              key={ex.payload}
              onClick={() => void analyze(ex.payload)}
              className={`whitespace-nowrap rounded border px-2.5 py-1 font-mono text-[11px] transition ${
                ex.malicious
                  ? 'border-[rgba(244,63,94,0.25)] bg-rose-500/[0.07] text-rose-300 hover:bg-rose-500/15'
                  : 'border-[rgba(16,185,129,0.25)] bg-emerald-500/[0.07] text-emerald-300 hover:bg-emerald-500/15'
              }`}
            >
              {ex.label}
            </button>
          ))}
        </div>

        {/* Live controls: active model, decision threshold, and 5-model comparison */}
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border border-[rgba(148,163,184,0.12)] bg-[#0c1017] px-3 py-2 text-[11.5px] text-[#8b95a7]">
          <label className="flex items-center gap-2">
            <span className="font-medium text-[#94a3b8]">Model:</span>
            <select
              aria-label="Select classification model"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="rounded border border-[rgba(148,163,184,0.2)] bg-[#12161f] px-2 py-1 text-[11.5px] text-[#f1f5f9] outline-none"
            >
              {MODEL_OPTIONS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="font-medium text-[#94a3b8]">Threshold:</span>
            <input
              aria-label="Decision threshold"
              type="range"
              min={0.2}
              max={0.95}
              step={0.05}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              style={{ ['--range-pct' as string]: `${((threshold - 0.2) / 0.75) * 100}%` }}
              className="range-slider w-24 cursor-pointer"
            />
            <span className="w-10 font-mono font-semibold tabular-nums text-[#7dd3fc]">{threshold.toFixed(2)}</span>
          </label>
          <label className="ml-auto flex cursor-pointer select-none items-center gap-2">
            <input type="checkbox" checked={compareAll} onChange={(e) => setCompareAll(e.target.checked)} className="h-3.5 w-3.5 accent-[#3b82f6]" />
            <Layers className="h-3.5 w-3.5 text-[#38bdf8]" />
            <span className="font-medium text-[#cbd5e1]">Compare all 5 models</span>
          </label>
        </div>

        {error && (
          <div className="mt-3 flex items-center gap-2 rounded-md border border-[rgba(244,63,94,0.32)] bg-rose-500/10 px-3 py-2 text-[12.5px] text-rose-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
        {result && <ResultCard event={result} />}
      </div>
    </section>
  )
}

/** Shared raw + normalized payload viewer (used by Scanner and EventDetailModal). */
export function PayloadBoxes({ event, rawLabel = 'Inspected payload' }: { event: ScanEvent; rawLabel?: string }) {
  const flags = event.obfuscation_flags ?? []
  const normChanged = !!event.normalized_query && event.normalized_query !== event.query.trim().toLowerCase()
  return (
    <div className="space-y-2.5">
      <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] px-3 py-2.5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#647084]">{rawLabel}</span>
          {flags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {flags.map((f) => (
                <span key={f} className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                  {f}
                </span>
              ))}
            </div>
          )}
        </div>
        <code className="block break-all font-mono text-[12.5px] text-[#cbd5e1]">{event.query}</code>
      </div>

      {normChanged && (
        <div className="rounded-md border border-[rgba(56,189,248,0.2)] bg-sky-500/[0.04] px-3 py-2">
          <div className="mb-0.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#7dd3fc]">
            Normalized input (used by model)
          </div>
          <code className="block break-all font-mono text-[12px] text-[#e0f2fe]">{event.normalized_query}</code>
        </div>
      )}
    </div>
  )
}

export function ExplanationList({ items, isThreat }: { items: FeatureContribution[]; isThreat: boolean }) {
  if (!items.length) return null
  const maxAbs = Math.max(...items.map((x) => Math.abs(x.contribution)), 0.01)

  return (
    <div className="mt-3 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#8b95a7]">
          <Sparkles className="h-3.5 w-3.5 text-[#38bdf8]" />
          <span>Detection Rationale (XAI - coef × x)</span>
        </div>
        <span className="text-[10.5px] text-[#647084]">
          {isThreat ? 'Top signals raising risk' : 'Top signals lowering risk'}
        </span>
      </div>
      <div className="space-y-1.5">
        {items.map((item) => {
          const width = Math.max(8, (Math.abs(item.contribution) / maxAbs) * 100)
          const pos = item.contribution >= 0
          return (
            <div key={item.feature} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-[11.5px] sm:grid-cols-[150px_1fr_72px]">
              <div className="flex min-w-0 items-center gap-1.5">
                <code className="truncate rounded bg-slate-400/10 px-1.5 py-0.5 font-mono text-[11px] text-[#f1f5f9]">{item.label}</code>
                <span className="hidden shrink-0 text-[10px] text-[#647084] sm:inline">{item.kind}</span>
              </div>
              <div className="hidden h-2 overflow-hidden rounded-sm bg-slate-400/10 sm:block">
                <div className={`h-full rounded-sm ${pos ? 'bg-[#f43f5e]' : 'bg-[#10b981]'}`} style={{ width: `${width}%` }} />
              </div>
              <div className={`text-right font-mono tabular-nums ${pos ? 'text-rose-300' : 'text-emerald-300'}`}>
                {pos ? '+' : ''}{item.contribution.toFixed(2)}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function LiveModelComparison({ items, activeModelId, threshold }: { items: ModelComparisonVerdict[]; activeModelId?: string; threshold?: number }) {
  if (!items.length) return null
  return (
    <div className="mt-3 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#8b95a7]">
          <Layers className="h-3.5 w-3.5 text-[#38bdf8]" />
          <span>Live 5-Model Comparison (same query)</span>
        </div>
        {typeof threshold === 'number' && <span className="font-mono text-[10.5px] text-[#647084]">Threshold: {threshold.toFixed(2)}</span>}
      </div>
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[460px] text-left text-[11.5px]">
          <thead>
            <tr className="border-b border-[rgba(148,163,184,0.12)] text-[10.5px] text-[#647084]">
              <th className="py-1.5 pr-2">Model</th>
              <th className="px-2 py-1.5">Verdict</th>
              <th className="px-2 py-1.5 text-right">Risk Score</th>
              <th className="px-2 py-1.5">Tag / Matched Rules</th>
              <th className="pl-2 py-1.5 text-right">Latency</th>
            </tr>
          </thead>
          <tbody>
            {items.map((m) => (
              <tr key={m.id} className={`border-t border-[rgba(148,163,184,0.08)] ${m.id === activeModelId ? 'bg-[#3b82f6]/[0.08]' : ''}`}>
                <td className="py-1.5 pr-2 font-medium text-[#e2e8f0]">
                  {m.name}
                  {m.id === activeModelId && <span className="ml-1.5 rounded bg-sky-500/15 px-1 py-0.5 text-[9px] font-semibold text-[#7dd3fc]">Active</span>}
                </td>
                <td className="px-2 py-1.5"><VerdictBadge verdict={m.verdict} /></td>
                <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#f1f5f9]">{(m.confidence * 100).toFixed(1)}%</td>
                <td className="px-2 py-1.5 text-[#8b95a7]">{m.matched_rules?.length ? m.matched_rules.join(', ') : m.attack_type ?? '—'}</td>
                <td className="pl-2 py-1.5 text-right font-mono tabular-nums text-[#94a3b8]">{m.latency_ms.toFixed(2)} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ResultCard({ event }: { event: ScanEvent }) {
  const isThreat = event.verdict === 'Suspicious'
  const pct = clamp(event.confidence * 100)
  const activeLabel = MODEL_OPTIONS.find((m) => m.id === event.model_id)?.label ?? 'Logistic Regression'

  return (
    <div className={`mt-4 rounded-lg border bg-[#0e121a] p-4 ${isThreat ? 'border-[rgba(244,63,94,0.28)]' : 'border-[rgba(16,185,129,0.28)]'}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className={`grid h-10 w-10 place-items-center rounded-md ${isThreat ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'}`}>
            {isThreat ? <AlertTriangle className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={event.verdict} size="lg" />
              <span className="font-mono text-[11px] text-[#7dd3fc]">
                {activeLabel}{typeof event.threshold === 'number' ? ` - t=${event.threshold.toFixed(2)}` : ''}
              </span>
              {typeof event.latency_ms === 'number' && (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#647084]">
                  <Clock className="h-3 w-3" />{event.latency_ms.toFixed(2)} ms
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-[#8b95a7]">
              <span>{isThreat ? event.attack_type ?? 'Generic / Obfuscated' : 'No SQL injection detected by the selected model'}</span>
              {isThreat && (
                <span
                  title="Assigned with post-detection Regex rules after the binary ML model flagged the query (not multi-class ML)"
                  className="inline-flex items-center gap-1 rounded border border-[rgba(148,163,184,0.18)] bg-slate-400/10 px-1.5 py-0.5 text-[10px] font-medium text-[#94a3b8]"
                >
                  <Info className="h-2.5 w-2.5" />Post-detection rule tag
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="text-right">
          <div className="font-mono text-2xl font-bold tabular-nums text-[#f1f5f9]">
            {pct.toFixed(pct < 1 ? 2 : 1)}<span className="text-sm font-medium text-[#8b95a7]">%</span>
          </div>
          <div className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#647084]">Risk Score</div>
        </div>
      </div>

      <div className="my-3.5 h-1.5 w-full overflow-hidden rounded-sm bg-slate-400/15">
        <div className={`h-full rounded-sm transition-all duration-500 ${isThreat ? 'bg-[#f43f5e]' : 'bg-[#10b981]'}`} style={{ width: `${Math.max(pct, 2)}%` }} />
      </div>

      <PayloadBoxes event={event} />
      <ExplanationList items={event.explanation ?? []} isThreat={isThreat} />
      <LiveModelComparison items={event.comparison ?? []} activeModelId={event.model_id} threshold={event.threshold} />

      <div className="mt-3 flex flex-wrap items-center gap-x-4 text-[12px] text-[#8b95a7]">
        {event.method && event.path && <span className="font-mono text-[#cbd5e1]">{event.method} {event.path}</span>}
        <span title={absoluteTime(event.ts)} className="ml-auto text-[#647084]">Saved to SQLite - just now</span>
      </div>
    </div>
  )
}
