import { useMemo, useState } from 'react'
import {
  Clock,
  Download,
  Inbox,
  Info,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react'
import { buildExportUrl } from '../lib/api'
import type { EventFilterParams, ScanEvent } from '../types'
import { absoluteTime, clamp, relativeTime, truncate } from '../lib/format'
import { ExplanationList } from './Scanner'
import { Card, EmptyState, SectionHeader, Skeleton, VerdictBadge } from './ui'

const ATTACK_TYPES = [
  'Tautology / Auth Bypass',
  'Union-based',
  'Stacked Queries',
  'Time-based Blind',
  'Error-based',
  'Command Execution',
  'Comment Injection',
  'Schema Enumeration',
  'Generic / Obfuscated',
]

export default function LiveFeed({
  events,
  ready,
  error,
  filter,
  onFilterChange,
}: {
  events: ScanEvent[] | null
  ready: boolean
  error: string | null
  filter: EventFilterParams
  onFilterChange: (next: EventFilterParams) => void
}) {
  const [selected, setSelected] = useState<ScanEvent | null>(null)

  const list = useMemo(() => events ?? [], [events])
  const csvUrl = buildExportUrl('csv', filter)
  const jsonUrl = buildExportUrl('json', filter)

  return (
    <section id="feed" className="scroll-mt-20">
      <Card className="p-5">
        <SectionHeader
          eyebrow="Real time · SQLite"
          title="Recent Detection Events"
          subtitle="Click any row to inspect normalization, rule tagging, and XAI rationale."
          right={
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={csvUrl}
                download="sql-sniffer-events.csv"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 text-[11.5px] font-medium text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.4)] hover:text-[#f1f5f9]"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </a>
              <a
                href={jsonUrl}
                download="sql-sniffer-events.json"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 text-[11.5px] font-medium text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.4)] hover:text-[#f1f5f9]"
              >
                <Download className="h-3.5 w-3.5" />
                JSON
              </a>
            </div>
          }
        />

        {/* Compact Filter Bar */}
        <div className="mb-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative flex items-center rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] lg:col-span-2">
            <Search className="pointer-events-none ml-2.5 h-3.5 w-3.5 shrink-0 text-[#647084]" />
            <input
              value={filter.q ?? ''}
              onChange={(e) => onFilterChange({ ...filter, q: e.target.value })}
              placeholder="Search payload or attack type…"
              className="h-8 w-full bg-transparent px-2 text-[12px] text-[#f1f5f9] placeholder:text-[#647084] outline-none"
            />
          </div>

          <select
            aria-label="Filter by verdict"
            value={filter.verdict ?? 'all'}
            onChange={(e) =>
              onFilterChange({
                ...filter,
                verdict: e.target.value as EventFilterParams['verdict'],
              })
            }
            className="h-8 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[12px] text-[#cbd5e1] outline-none"
          >
            <option value="all">All verdicts</option>
            <option value="Suspicious">Suspicious</option>
            <option value="Normal">Normal</option>
          </select>

          <select
            aria-label="Filter by attack type"
            value={filter.attack_type ?? 'all'}
            onChange={(e) => onFilterChange({ ...filter, attack_type: e.target.value })}
            className="h-8 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[12px] text-[#cbd5e1] outline-none"
          >
            <option value="all">All attack tags</option>
            {ATTACK_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <div className="flex gap-2">
            <select
              aria-label="Minimum risk"
              value={String(filter.min_risk ?? 0)}
              onChange={(e) =>
                onFilterChange({ ...filter, min_risk: Number(e.target.value) })
              }
              className="h-8 flex-1 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[12px] text-[#cbd5e1] outline-none"
            >
              <option value="0">Risk ≥ 0%</option>
              <option value="50">Risk ≥ 50%</option>
              <option value="70">Risk ≥ 70%</option>
              <option value="90">Risk ≥ 90%</option>
            </select>
            <select
              aria-label="Time range"
              value={String(filter.hours ?? 0)}
              onChange={(e) =>
                onFilterChange({ ...filter, hours: Number(e.target.value) })
              }
              className="h-8 flex-1 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[12px] text-[#cbd5e1] outline-none"
            >
              <option value="0">All time</option>
              <option value="1">Last 1h</option>
              <option value="24">Last 24h</option>
              <option value="168">Last 7d</option>
            </select>
          </div>
        </div>

        {error && !ready && (
          <div className="mb-3 rounded-md border border-[rgba(245,158,11,0.3)] bg-amber-500/10 px-3 py-2 text-[12px] text-amber-300">
            Connecting to backend…
          </div>
        )}

        {!ready && !events ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-7 w-7" />}
            title="No matching events"
            hint="Adjust filters or run a query/CSV scan above."
          />
        ) : (
          <div className="scroll-thin max-h-[28rem] overflow-auto">
            <table className="w-full min-w-[700px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[rgba(148,163,184,0.13)] text-[11.5px] font-semibold text-[#8b95a7]">
                  <th className="py-2 pr-3">Payload &amp; Rule Tag</th>
                  <th className="px-3 py-2">Verdict</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2 text-right">Risk</th>
                  <th className="py-2 pl-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <FeedRow key={e.id} event={e} onClick={() => setSelected(e)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected && (
        <EventDetailModal event={selected} onClose={() => setSelected(null)} />
      )}
    </section>
  )
}

function FeedRow({
  event,
  onClick,
}: {
  event: ScanEvent
  onClick: () => void
}) {
  const isThreat = event.verdict === 'Suspicious'

  return (
    <tr
      onClick={onClick}
      className="cursor-pointer border-t border-[rgba(148,163,184,0.08)] transition-colors hover:bg-slate-400/[0.06]"
    >
      <td className="py-2.5 pr-3 align-middle">
        <div className="flex items-center gap-2.5">
          <span
            className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${
              isThreat
                ? 'bg-rose-500/15 text-rose-300'
                : 'bg-sky-500/10 text-sky-300'
            }`}
          >
            {isThreat ? (
              <ShieldAlert className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
          </span>
          <div className="min-w-0">
            <code className="block max-w-[340px] truncate font-mono text-[12px] font-medium text-[#f1f5f9]">
              {truncate(event.query, 80)}
            </code>
            <div className="text-[11px] text-[#8b95a7]">
              {event.attack_type || 'No injection signature'}
              {event.method && event.path ? ` · ${event.method} ${event.path}` : ''}
            </div>
          </div>
        </div>
      </td>
      <td className="px-3 py-2.5 align-middle">
        <VerdictBadge verdict={event.verdict} />
      </td>
      <td className="px-3 py-2.5 align-middle font-mono text-[11px] text-[#8b95a7]">
        {event.source ?? 'scanner'}
      </td>
      <td className="px-3 py-2.5 text-right align-middle font-mono text-[12px] tabular-nums text-[#cbd5e1]">
        {(event.confidence * 100).toFixed(event.confidence < 0.01 ? 2 : 0)}%
      </td>
      <td
        className="whitespace-nowrap py-2.5 pl-3 text-right align-middle font-mono text-[11.5px] tabular-nums text-[#8b95a7]"
        title={absoluteTime(event.ts)}
      >
        {relativeTime(event.ts)}
      </td>
    </tr>
  )
}

function EventDetailModal({
  event,
  onClose,
}: {
  event: ScanEvent
  onClose: () => void
}) {
  const isThreat = event.verdict === 'Suspicious'
  const pct = clamp(event.confidence * 100)
  const flags = event.obfuscation_flags ?? []

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-2xl rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#12161f] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={event.verdict} size="lg" />
              <span className="font-mono text-sm font-bold text-[#f1f5f9]">
                {pct.toFixed(pct < 1 ? 2 : 1)}% risk
              </span>
              {typeof event.latency_ms === 'number' && (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#8b95a7]">
                  <Clock className="h-3 w-3" />
                  {event.latency_ms.toFixed(2)} ms
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[#8b95a7]">
              <span>Event #{event.id}</span>
              <span>·</span>
              <span>{absoluteTime(event.ts)}</span>
              <span>·</span>
              <span className="font-mono">{event.source ?? 'scanner'}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event details"
            className="grid h-8 w-8 place-items-center rounded-md border border-[rgba(148,163,184,0.16)] text-[#8b95a7] hover:text-[#f1f5f9]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isThreat && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="font-semibold text-[#f1f5f9]">
              {event.attack_type ?? 'Generic / Obfuscated'}
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-[rgba(148,163,184,0.2)] bg-slate-400/10 px-1.5 py-0.5 text-[10.5px] text-[#94a3b8]">
              <Info className="h-3 w-3" />
              Post-detection rule tag (Regex, not multi-class ML)
            </span>
          </div>
        )}

        <div className="space-y-2.5">
          <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] p-3">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#647084]">
                Raw Payload
              </span>
              <div className="flex flex-wrap gap-1">
                {flags.map((f) => (
                  <span
                    key={f}
                    className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300"
                  >
                    {f}
                  </span>
                ))}
              </div>
            </div>
            <code className="block break-all font-mono text-[12px] text-[#e2e8f0]">
              {event.query}
            </code>
          </div>

          {event.normalized_query &&
            event.normalized_query !== event.query.trim().toLowerCase() && (
            <div className="rounded-md border border-[rgba(56,189,248,0.2)] bg-sky-500/[0.05] p-3">
              <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#7dd3fc]">
                Normalized Input (used by model)
              </div>
              <code className="block break-all font-mono text-[12px] text-[#e0f2fe]">
                {event.normalized_query}
              </code>
            </div>
          )}

          <ExplanationList items={event.explanation ?? []} isThreat={isThreat} />

          {event.log_line && (
            <div className="rounded-md border border-[rgba(148,163,184,0.12)] bg-[#0c1017] p-2.5">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#647084]">
                Access Log Entry
              </div>
              <code className="block break-all font-mono text-[11px] text-[#94a3b8]">
                {event.log_line}
              </code>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
