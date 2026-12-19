import { useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Clock, Download, Inbox, Info, Loader2, RotateCcw, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { downloadEventsExport } from '../lib/api'
import type { EventFilterParams, ScanEvent } from '../types'
import { absoluteTime, clamp, relativeTime, truncate } from '../lib/format'
import { ExplanationList, PayloadBoxes } from './Scanner'
import { Card, ConfirmModal, EmptyState, SectionHeader, Skeleton, VerdictBadge } from './ui'

const ATTACK_TYPES = [
  'Tautology / Auth Bypass', 'Union-based', 'Stacked Queries', 'Time-based Blind',
  'Error-based', 'Command Execution', 'Comment Injection', 'Schema Enumeration', 'Generic / Obfuscated',
]

const SOURCES = [
  { value: 'scanner', label: 'scanner' },
  { value: 'csv-batch', label: 'csv-batch' },
  { value: 'log-import', label: 'log-import' },
  { value: 'log-monitor', label: 'log-monitor' },
]

const SELECT_CLS = 'h-8 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[12px] text-[#cbd5e1] outline-none'

export default function LiveFeed({
  events, totalCount = null, page = 1, pageSize = 25, totalPages = 1, ready, loading = false, error, filter, onFilterChange, onResetEvents,
}: {
  events: ScanEvent[] | null
  totalCount?: number | null
  page?: number
  pageSize?: number
  totalPages?: number
  ready: boolean
  loading?: boolean
  error: string | null
  filter: EventFilterParams
  onFilterChange: (next: EventFilterParams) => void
  onResetEvents: () => Promise<{ cleared: number }>
}) {
  const [selected, setSelected] = useState<ScanEvent | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetErr, setResetErr] = useState<string | null>(null)
  const [exportErr, setExportErr] = useState<string | null>(null)
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null)
  const list = events ?? []

  async function handleConfirmReset() {
    setResetBusy(true)
    setResetErr(null)
    try {
      await onResetEvents()
      setResetOpen(false)
    } catch (err) {
      setResetErr((err as Error).message || 'Failed to reset events')
    } finally {
      setResetBusy(false)
    }
  }

  async function handleExport(fmt: 'csv' | 'json') {
    setExporting(fmt)
    setExportErr(null)
    try {
      await downloadEventsExport(fmt, filter)
    } catch (err) {
      setExportErr((err as Error).message || `Failed to export ${fmt.toUpperCase()}`)
    } finally {
      setExporting(null)
    }
  }
  const hasActiveFilter = Boolean(
    (filter.q && filter.q.trim()) ||
    (filter.verdict && filter.verdict !== 'all') ||
    (filter.attack_type && filter.attack_type !== 'all') ||
    (filter.source && filter.source !== 'all') ||
    (filter.min_risk && filter.min_risk > 0) ||
    (filter.hours && filter.hours > 0),
  )
  const total = totalCount ?? list.length
  const startRow = total === 0 ? 0 : (page - 1) * pageSize + 1
  const endRow = total === 0 ? 0 : Math.min(total, startRow + list.length - 1)

  return (
    <section id="feed" className="scroll-mt-20">
      <Card className="p-5">
        <SectionHeader
          eyebrow="Real time - SQLite"
          title="Recent Detection Events"
          subtitle="Filters also update KPIs, Threat Timeline, Attack Types, and full streaming CSV/JSON exports."
          right={
            <div className="flex items-center gap-2">
              {loading && ready && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#647084]" aria-label="Refreshing events" />}
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => onFilterChange({ page: 1, page_size: filter.page_size ?? 25, verdict: 'all', attack_type: 'all', source: 'all', min_risk: 0, q: '', hours: 0 })}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-[rgba(56,189,248,0.3)] bg-sky-500/10 px-2.5 text-[11.5px] font-medium text-[#7dd3fc] transition hover:bg-sky-500/20"
                >
                  <X className="h-3 w-3" />Clear filters
                </button>
              )}
              {(['csv', 'json'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => void handleExport(fmt)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 text-[11.5px] font-medium uppercase text-[#cbd5e1] transition hover:text-[#f1f5f9] disabled:opacity-45"
                >
                  {exporting === fmt ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  {fmt}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setResetErr(null)
                  setResetOpen(true)
                }}
                disabled={resetBusy || total === 0}
                title="Clear all detection events only (keeps SMTP and model settings)"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(244,63,94,0.28)] bg-rose-500/10 px-2.5 text-[11.5px] font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            </div>
          }
        />

        {exportErr && (
          <div role="alert" className="mb-3 rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
            {exportErr}
          </div>
        )}

        {/* Filter bar */}
        <div className="mb-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <div className="flex items-center rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] lg:col-span-2">
            <Search className="ml-2.5 h-3.5 w-3.5 shrink-0 text-[#647084]" />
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
            onChange={(e) => onFilterChange({ ...filter, verdict: e.target.value as EventFilterParams['verdict'] })}
            className={SELECT_CLS}
          >
            <option value="all">All verdicts</option>
            <option value="Suspicious">Suspicious</option>
            <option value="Normal">Normal</option>
          </select>

          <select
            aria-label="Filter by attack type"
            value={filter.attack_type ?? 'all'}
            onChange={(e) => onFilterChange({ ...filter, attack_type: e.target.value })}
            className={SELECT_CLS}
          >
            <option value="all">All attack tags</option>
            {ATTACK_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>

          <select
            aria-label="Filter by source"
            value={filter.source ?? 'all'}
            onChange={(e) => onFilterChange({ ...filter, source: e.target.value })}
            className={SELECT_CLS}
          >
            <option value="all">All sources</option>
            {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>

          <div className="flex gap-2">
            <select
              aria-label="Minimum risk"
              value={String(filter.min_risk ?? 0)}
              onChange={(e) => onFilterChange({ ...filter, min_risk: Number(e.target.value) })}
              className={`${SELECT_CLS} flex-1`}
            >
              {[0, 50, 70, 90].map((v) => <option key={v} value={v}>Risk ≥ {v}%</option>)}
            </select>
            <select
              aria-label="Time range"
              value={String(filter.hours ?? 0)}
              onChange={(e) => onFilterChange({ ...filter, hours: Number(e.target.value) })}
              className={`${SELECT_CLS} flex-1`}
            >
              <option value="0">All time</option>
              <option value="1">Last 1h</option>
              <option value="24">Last 24h</option>
              <option value="168">Last 7d</option>
            </select>
          </div>
        </div>

        {error && (
          <div className="mb-3 rounded-md border border-[rgba(245,158,11,0.3)] bg-amber-500/10 px-3 py-2 text-[12px] text-amber-300">
            {ready ? error : 'Connecting to backend…'}
          </div>
        )}

        {!ready && !events ? (
          <div className="space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
        ) : list.length === 0 ? (
          <EmptyState icon={<Inbox className="h-7 w-7" />} title="No matching events" hint="Adjust filters or run a query/CSV scan above." />
        ) : (
          <>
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
                  {list.map((e) => <FeedRow key={e.id} event={e} onClick={() => setSelected(e)} />)}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(148,163,184,0.12)] pt-3 text-[12px] text-[#8b95a7]">
              <div className="flex flex-wrap items-center gap-2.5">
                <span>
                  Showing <strong className="font-mono text-[#cbd5e1]">{startRow.toLocaleString()}-{endRow.toLocaleString()}</strong> of{' '}
                  <strong className="font-mono text-[#cbd5e1]">{total.toLocaleString()}</strong> events
                </span>
                <select
                  aria-label="Rows per page"
                  value={String(pageSize)}
                  onChange={(e) => onFilterChange({ ...filter, page: 1, page_size: Number(e.target.value) })}
                  className="h-7 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[11.5px] text-[#cbd5e1] outline-none"
                >
                  {[25, 50, 100].map((sz) => (
                    <option key={sz} value={sz}>{sz} / page</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="First page"
                  disabled={page <= 1}
                  onClick={() => onFilterChange({ ...filter, page: 1 })}
                  className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronsLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => onFilterChange({ ...filter, page: Math.max(1, page - 1) })}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[11.5px] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />Prev
                </button>
                <span className="px-2 font-mono text-[11.5px] tabular-nums text-[#cbd5e1]">
                  {page.toLocaleString()} / {Math.max(1, totalPages).toLocaleString()}
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={page >= totalPages}
                  onClick={() => onFilterChange({ ...filter, page: Math.min(totalPages, page + 1) })}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[11.5px] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Next<ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Last page"
                  disabled={page >= totalPages}
                  onClick={() => onFilterChange({ ...filter, page: Math.max(1, totalPages) })}
                  className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronsRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </Card>

      {selected && <EventDetailModal event={selected} onClose={() => setSelected(null)} />}
      <ConfirmModal
        open={resetOpen}
        title="Reset all detection events?"
        description="This permanently clears all recorded detection events from SQLite."
        items={[
          `All ${total.toLocaleString()} detection event${total === 1 ? '' : 's'} and dashboard counters/charts`,
          'Your SMTP settings, alert rules, delivery logs, and global model settings will NOT be touched',
        ]}
        confirmLabel="Reset events"
        busy={resetBusy}
        error={resetErr}
        onConfirm={() => void handleConfirmReset()}
        onCancel={() => {
          setResetOpen(false)
          setResetErr(null)
        }}
      />
    </section>
  )
}

function FeedRow({ event, onClick }: { event: ScanEvent; onClick: () => void }) {
  const isThreat = event.verdict === 'Suspicious'
  return (
    <tr onClick={onClick} className="cursor-pointer border-t border-[rgba(148,163,184,0.08)] transition-colors hover:bg-slate-400/[0.06]">
      <td className="py-2.5 pr-3">
        <div className="flex items-center gap-2.5">
          <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${isThreat ? 'bg-rose-500/15 text-rose-300' : 'bg-sky-500/10 text-sky-300'}`}>
            {isThreat ? <ShieldAlert className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0">
            <code className="block max-w-[340px] truncate font-mono text-[12px] font-medium text-[#f1f5f9]">{truncate(event.query, 80)}</code>
            <div className="text-[11px] text-[#8b95a7]">
              {event.attack_type || 'No injection signature'}{event.method && event.path ? ` - ${event.method} ${event.path}` : ''}
            </div>
          </div>
        </div>
      </td>
      <td className="px-3 py-2.5"><VerdictBadge verdict={event.verdict} /></td>
      <td className="px-3 py-2.5 font-mono text-[11px] text-[#8b95a7]">{event.source ?? 'scanner'}</td>
      <td className="px-3 py-2.5 text-right font-mono text-[12px] tabular-nums text-[#cbd5e1]">
        {(event.confidence * 100).toFixed(event.confidence < 0.01 ? 2 : 0)}%
      </td>
      <td className="whitespace-nowrap py-2.5 pl-3 text-right font-mono text-[11.5px] tabular-nums text-[#8b95a7]" title={absoluteTime(event.ts)}>
        {relativeTime(event.ts)}
      </td>
    </tr>
  )
}

function EventDetailModal({ event, onClose }: { event: ScanEvent; onClose: () => void }) {
  const isThreat = event.verdict === 'Suspicious'
  const pct = clamp(event.confidence * 100)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]" onClick={onClose} role="dialog" aria-modal="true">
      <div className="w-full max-w-2xl rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#12161f] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <VerdictBadge verdict={event.verdict} size="lg" />
              <span className="font-mono text-sm font-bold text-[#f1f5f9]">{pct.toFixed(pct < 1 ? 2 : 1)}% risk</span>
              {typeof event.latency_ms === 'number' && (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#8b95a7]">
                  <Clock className="h-3 w-3" />{event.latency_ms.toFixed(2)} ms
                </span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[#8b95a7]">
              <span>Event #{event.id}</span><span>-</span><span>{absoluteTime(event.ts)}</span><span>-</span>
              <span className="font-mono">{event.source ?? 'scanner'}</span>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close event details" className="grid h-8 w-8 place-items-center rounded-md border border-[rgba(148,163,184,0.16)] text-[#8b95a7] hover:text-[#f1f5f9]">
            <X className="h-4 w-4" />
          </button>
        </div>

        {isThreat && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="font-semibold text-[#f1f5f9]">{event.attack_type ?? 'Generic / Obfuscated'}</span>
            <span className="inline-flex items-center gap-1 rounded border border-[rgba(148,163,184,0.2)] bg-slate-400/10 px-1.5 py-0.5 text-[10.5px] text-[#94a3b8]">
              <Info className="h-3 w-3" />Post-detection rule tag (Regex, not multi-class ML)
            </span>
          </div>
        )}

        <PayloadBoxes event={event} rawLabel="Raw Payload" />
        <ExplanationList items={event.explanation ?? []} isThreat={isThreat} />

        {event.log_line && (
          <div className="mt-2.5 rounded-md border border-[rgba(148,163,184,0.12)] bg-[#0c1017] p-2.5">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#647084]">Access Log Entry</div>
            <code className="block break-all font-mono text-[11px] text-[#94a3b8]">{event.log_line}</code>
          </div>
        )}
      </div>
    </div>
  )
}
