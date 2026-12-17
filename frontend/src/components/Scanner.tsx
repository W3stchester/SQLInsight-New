import { useState } from 'react'
import {
  AlertTriangle,
  Loader2,
  Search,
  ShieldCheck,
  Target,
} from 'lucide-react'
import { postScan } from '../lib/api'
import type { ScanEvent } from '../types'
import { absoluteTime, clamp } from '../lib/format'
import { VerdictBadge } from './ui'

const EXAMPLES: { label: string; payload: string; malicious: boolean }[] = [
  { label: "admin' OR '1'='1", payload: "admin' OR '1'='1", malicious: true },
  {
    label: 'UNION SELECT credentials',
    payload: 'UNION SELECT username,password FROM users--',
    malicious: true,
  },
  { label: 'pg_sleep(10) blind', payload: "' OR pg_sleep(10)--", malicious: true },
  {
    label: '1; DROP TABLE users--',
    payload: '1; DROP TABLE users--',
    malicious: true,
  },
  { label: 'blue running shoes', payload: 'blue running shoes', malicious: false },
  {
    label: 'wireless headphones',
    payload: 'best wireless headphones under 100',
    malicious: false,
  },
]

export default function Scanner({ onScanned }: { onScanned?: () => void }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<ScanEvent | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function analyze(payload?: string) {
    const q = (payload ?? query).trim()
    if (!q) return
    if (payload) setQuery(payload)
    setLoading(true)
    setError(null)
    try {
      const event = await postScan(q)
      setResult(event)
      onScanned?.()
    } catch (e) {
      setError((e as Error).message || 'Scan failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section id="scanner" className="space-y-4">
      {/* Page Header (Sql-AiStudio style) */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold tracking-[-0.03em] text-[#f1f5f9] sm:text-[26px]">
            SQL Injection Detection
          </h1>
          <p className="mt-1 text-[13.5px] leading-[1.45] text-[#8b95a7]">
            Inspect queries in real time with the Logistic Regression classifier to flag tautologies, UNION probes, and blind attacks.
          </p>
        </div>
      </div>

      {/* Console Input Panel */}
      <div className="panel p-4 sm:p-5">
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex flex-1 items-center rounded-md border border-[rgba(148,163,184,0.24)] bg-[#0c1017] transition focus-within:border-[rgba(148,163,184,0.44)]">
            <Search className="pointer-events-none ml-3 h-4 w-4 shrink-0 text-[#8b95a7]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void analyze()
              }}
              placeholder="Paste a SQL query or payload…"
              spellCheck={false}
              autoComplete="off"
              className="h-10 w-full bg-transparent px-3 font-mono text-[13px] text-[#f1f5f9] placeholder:text-[#647084] outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void analyze()}
            disabled={loading || !query.trim()}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[rgba(147,197,253,0.25)] bg-[#3b82f6] px-5 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.16)] transition hover:bg-[#2563eb] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Target className="h-4 w-4" />
            )}
            <span>{loading ? 'Analyzing…' : 'Analyze'}</span>
          </button>
        </div>

        {/* Example payload buttons */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11.5px] font-medium text-[#647084]">
            Samples:
          </span>
          {EXAMPLES.map((ex) => (
            <button
              type="button"
              key={ex.payload}
              onClick={() => void analyze(ex.payload)}
              className={`rounded border px-2.5 py-1 font-mono text-[11px] transition whitespace-nowrap ${
                ex.malicious
                  ? 'border-[rgba(244,63,94,0.25)] bg-rose-500/[0.07] text-rose-300 hover:border-[rgba(244,63,94,0.45)] hover:bg-rose-500/15'
                  : 'border-[rgba(16,185,129,0.25)] bg-emerald-500/[0.07] text-emerald-300 hover:border-[rgba(16,185,129,0.45)] hover:bg-emerald-500/15'
              }`}
            >
              {ex.label}
            </button>
          ))}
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

function ResultCard({ event }: { event: ScanEvent }) {
  const isThreat = event.verdict === 'Suspicious'
  const pct = clamp(event.confidence * 100)

  return (
    <div
      key={event.id}
      className={`mt-4 rounded-lg border p-4 ${
        isThreat
          ? 'border-[rgba(244,63,94,0.28)] bg-[#0e121a]'
          : 'border-[rgba(16,185,129,0.28)] bg-[#0e121a]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span
            className={`grid h-10 w-10 place-items-center rounded-md ${
              isThreat
                ? 'bg-rose-500/15 text-rose-300'
                : 'bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {isThreat ? (
              <AlertTriangle className="h-5 w-5" />
            ) : (
              <ShieldCheck className="h-5 w-5" />
            )}
          </span>
          <div>
            <VerdictBadge verdict={event.verdict} size="lg" />
            <div className="mt-1 text-[12.5px] text-[#8b95a7]">
              {isThreat
                ? event.attack_type ?? 'Potential injection'
                : 'No injection signature detected'}
            </div>
          </div>
        </div>

        <div className="text-right">
          <div className="font-mono text-2xl font-bold tabular-nums text-[#f1f5f9]">
            {pct.toFixed(pct < 1 ? 2 : 1)}
            <span className="text-sm font-medium text-[#8b95a7]">%</span>
          </div>
          <div className="text-[11px] font-medium uppercase tracking-[0.04em] text-[#647084]">
            Confidence
          </div>
        </div>
      </div>

      {/* Confidence track */}
      <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-sm bg-slate-400/15">
        <div
          className={`h-full rounded-sm transition-all duration-500 ${
            isThreat ? 'bg-[#f43f5e]' : 'bg-[#10b981]'
          }`}
          style={{ width: `${Math.max(pct, 2)}%` }}
        />
      </div>

      {/* Inspected payload */}
      <div className="mt-3.5 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] px-3 py-2.5">
        <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#647084]">
          Inspected payload
        </div>
        <code className="block break-all font-mono text-[12.5px] text-[#cbd5e1]">
          {event.query}
        </code>
      </div>

      {/* Metadata line */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-[#8b95a7]">
        {event.method && event.path && (
          <span className="font-mono text-[#cbd5e1]">
            {event.method} {event.path}
          </span>
        )}
        <span title={absoluteTime(event.ts)} className="ml-auto text-[#647084]">
          just now
        </span>
      </div>
    </div>
  )
}
