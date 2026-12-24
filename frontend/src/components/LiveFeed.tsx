import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Clock, Download, Inbox, Info, Loader2, RotateCcw, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { downloadEventsExport, patchEventReview } from '../lib/api'
import type { EventFilterParams, ReviewFilter, ScanEvent } from '../types'
import { absoluteTime, clamp, formatModelName, formatModelShortName, formatThreshold, formatTimestamp, getTimeZoneDisplayName, truncate } from '../lib/format'
import { useTimeZone } from '../lib/timezone'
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

const REVIEW_OPTIONS: Array<{ value: ReviewFilter; label: string }> = [
  { value: 'all', label: 'All review states' },
  { value: 'unreviewed', label: 'Unreviewed' },
  { value: 'reviewed', label: 'Reviewed / labeled' },
  { value: 'normal', label: 'Label: Normal' },
  { value: 'suspicious', label: 'Label: Suspicious' },
  { value: 'tp', label: 'TP (True Positive)' },
  { value: 'tn', label: 'TN (True Negative)' },
  { value: 'fp', label: 'FP (False Positive)' },
  { value: 'fn', label: 'FN (False Negative)' },
]

const SELECT_CLS = 'h-8 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[12px] text-[#cbd5e1] outline-none'

export default function LiveFeed({
  events,
  totalCount = null,
  page = 1,
  pageSize = 25,
  totalPages = 1,
  ready,
  loading = false,
  error,
  filter,
  onFilterChange,
  onResetEvents,
  onEventUpdated,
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
  onEventUpdated?: () => void
}) {
  const { timeZone } = useTimeZone()
  const [selected, setSelected] = useState<ScanEvent | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetErr, setResetErr] = useState<string | null>(null)
  const [exportErr, setExportErr] = useState<string | null>(null)
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null)
  const [pageInput, setPageInput] = useState(String(page))
  const list = events ?? []

  const safeTotalPages = Math.max(1, totalPages)

  useEffect(() => {
    setPageInput(String(page))
  }, [page])

  function commitPageInput() {
    const raw = pageInput.trim()
    const num = Number.parseInt(raw, 10)
    if (!Number.isFinite(num) || raw === '') {
      setPageInput(String(page))
      return
    }
    const target = Math.max(1, Math.min(safeTotalPages, num))
    setPageInput(String(target))
    if (target !== page) {
      onFilterChange({ ...filter, page: target })
    }
  }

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
      await downloadEventsExport(fmt, filter, timeZone)
    } catch (err) {
      setExportErr((err as Error).message || `Failed to export ${fmt.toUpperCase()}`)
    } finally {
      setExporting(null)
    }
  }

  const hasActiveFilter = Boolean(
    (filter.q && filter.q.trim()) ||
    (filter.verdict && filter.verdict !== 'all') ||
    (filter.review && filter.review !== 'all') ||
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
          eyebrow={`Real time - SQLite - ${getTimeZoneDisplayName(timeZone)}`}
          title="Recent Detection Events"
          subtitle="Filters also update KPIs, confusion metrics, Threat Timeline, Attack Types, and full streaming CSV/JSON exports."
          right={
            <div className="flex items-center gap-2">
              {loading && ready && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#647084]" aria-label="Refreshing events" />}
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => onFilterChange({ page: 1, page_size: filter.page_size ?? 25, verdict: 'all', review: 'all', attack_type: 'all', source: 'all', min_risk: 0, q: '', hours: 0 })}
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
        <div className="mb-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-7">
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
            aria-label="Filter by review status"
            value={filter.review ?? 'all'}
            onChange={(e) => onFilterChange({ ...filter, review: e.target.value as ReviewFilter })}
            className={SELECT_CLS}
          >
            {REVIEW_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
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
              className={`${SELECT_CLS} flex-1 min-w-0`}
            >
              {[0, 50, 70, 90].map((v) => <option key={v} value={v}>≥ {v}%</option>)}
            </select>
            <select
              aria-label="Time range"
              value={String(filter.hours ?? 0)}
              onChange={(e) => onFilterChange({ ...filter, hours: Number(e.target.value) })}
              className={`${SELECT_CLS} flex-1 min-w-0`}
            >
              <option value="0">All</option>
              <option value="1">1h</option>
              <option value="24">24h</option>
              <option value="168">7d</option>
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
              <table className="w-full min-w-[880px] border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[rgba(148,163,184,0.13)] text-[11.5px] font-semibold text-[#8b95a7]">
                    <th className="py-2 pr-3">Payload &amp; Rule Tag</th>
                    <th className="px-3 py-2">Verdict</th>
                    <th className="px-3 py-2">Review</th>
                    <th className="px-3 py-2">Engine</th>
                    <th className="px-3 py-2">Source</th>
                    <th className="px-3 py-2 text-right">Risk</th>
                    <th className="py-2 pl-3 text-right">Time ({getTimeZoneDisplayName(timeZone)})</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((e) => (
                    <FeedRow key={e.id} event={e} timeZone={timeZone} onClick={() => setSelected(e)} />
                  ))}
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

                <div className="flex items-center gap-1.5 px-1 font-mono text-[11.5px] tabular-nums text-[#8b95a7]">
                  <input
                    type="number"
                    min={1}
                    max={safeTotalPages}
                    aria-label="Go to page number"
                    title="Type a page number and press Enter"
                    value={pageInput}
                    onChange={(e) => setPageInput(e.target.value)}
                    onBlur={commitPageInput}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitPageInput()
                        e.currentTarget.blur()
                      }
                    }}
                    className="h-7 w-14 rounded border border-[rgba(148,163,184,0.22)] bg-[#0c1017] px-1.5 text-center font-mono text-[11.5px] text-[#f1f5f9] outline-none [appearance:textfield] focus:border-[rgba(96,165,250,0.6)] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                  <span>/ {safeTotalPages.toLocaleString()}</span>
                </div>

                <button
                  type="button"
                  aria-label="Next page"
                  disabled={page >= safeTotalPages}
                  onClick={() => onFilterChange({ ...filter, page: Math.min(safeTotalPages, page + 1) })}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[11.5px] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Next<ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Last page"
                  disabled={page >= safeTotalPages}
                  onClick={() => onFilterChange({ ...filter, page: safeTotalPages })}
                  className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronsRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </Card>

      {selected && (
        <EventDetailModal
          event={selected}
          timeZone={timeZone}
          onClose={() => setSelected(null)}
          onReviewed={(updated) => {
            setSelected(updated)
            onEventUpdated?.()
          }}
        />
      )}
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

function ReviewOutcomeBadge({ outcome }: { outcome?: ScanEvent['outcome'] }) {
  if (!outcome) {
    return <span className="font-mono text-[11px] text-[#647084]">Unreviewed</span>
  }
  const cls =
    outcome === 'TP' || outcome === 'TN'
      ? 'border-[rgba(16,185,129,0.32)] bg-emerald-500/10 text-[#6ee7b7]'
      : 'border-[rgba(244,63,94,0.32)] bg-rose-500/10 text-[#fda4af]'
  return (
    <span className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${cls}`}>
      {outcome}
    </span>
  )
}

function FeedRow({ event, timeZone, onClick }: { event: ScanEvent; timeZone: string; onClick: () => void }) {
  const isThreat = event.verdict === 'Suspicious'
  return (
    <tr onClick={onClick} className="cursor-pointer border-t border-[rgba(148,163,184,0.08)] transition-colors hover:bg-slate-400/[0.06]">
      <td className="py-2.5 pr-3">
        <div className="flex items-center gap-2.5">
          <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${isThreat ? 'bg-rose-500/15 text-rose-300' : 'bg-sky-500/10 text-sky-300'}`}>
            {isThreat ? <ShieldAlert className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          </span>
          <div className="min-w-0">
            <code className="block max-w-[320px] truncate font-mono text-[12px] font-medium text-[#f1f5f9]">{truncate(event.query, 80)}</code>
            <div className="text-[11px] text-[#8b95a7]">
              {event.attack_type || 'No injection signature'}{event.method && event.path ? ` - ${event.method} ${event.path}` : ''}
            </div>
          </div>
        </div>
      </td>
      <td className="px-3 py-2.5"><VerdictBadge verdict={event.verdict} /></td>
      <td className="px-3 py-2.5"><ReviewOutcomeBadge outcome={event.outcome} /></td>
      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px]" title={formatModelName(event.model_id) ?? 'Not recorded (legacy event)'}>
        {event.model_id ? (
          <div className="leading-tight">
            <span className="text-[#cbd5e1]">{formatModelShortName(event.model_id)}</span>
            {formatThreshold(event.threshold) && (
              <span className="block text-[10px] text-[#7dd3fc]">{formatThreshold(event.threshold)}</span>
            )}
          </div>
        ) : (
          <span className="text-[#647084]">Legacy</span>
        )}
      </td>
      <td className="px-3 py-2.5 font-mono text-[11px] text-[#8b95a7]">{event.source ?? 'scanner'}</td>
      <td className="px-3 py-2.5 text-right font-mono text-[12px] tabular-nums text-[#cbd5e1]">
        {(event.confidence * 100).toFixed(event.confidence < 0.01 ? 2 : 0)}%
      </td>
      <td className="whitespace-nowrap py-2.5 pl-3 text-right font-mono text-[11.5px] tabular-nums text-[#8b95a7]" title={absoluteTime(event.ts, timeZone)}>
        {formatTimestamp(event.ts, timeZone)}
      </td>
    </tr>
  )
}

function EventDetailModal({
  event,
  timeZone,
  onClose,
  onReviewed,
}: {
  event: ScanEvent
  timeZone: string
  onClose: () => void
  onReviewed: (updated: ScanEvent) => void
}) {
  const isThreat = event.verdict === 'Suspicious'
  const pct = clamp(event.confidence * 100)
  const [saving, setSaving] = useState(false)
  const [reviewErr, setReviewErr] = useState<string | null>(null)
  const currentGt = event.ground_truth ?? null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function setGroundTruth(gt: 0 | 1 | null) {
    if (saving || gt === currentGt) return
    setSaving(true)
    setReviewErr(null)
    try {
      const updated = await patchEventReview(event.id, gt)
      onReviewed(updated)
    } catch (err) {
      setReviewErr((err as Error).message || 'Failed to save review label')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]" onClick={onClose} role="dialog" aria-modal="true">
      <div
        className="no-scrollbar max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-[rgba(148,163,184,0.22)] bg-[#12161f] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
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
              <span>Event #{event.id}</span><span>-</span><span className="font-mono">{absoluteTime(event.ts, timeZone)}</span><span>-</span>
              <span className="font-mono">{event.source ?? 'scanner'}</span>
              <span>-</span>
              <span className="font-mono text-[#7dd3fc]">
                {formatModelName(event.model_id) ?? 'Legacy (unrecorded model)'}
                {formatThreshold(event.threshold) ? ` (${formatThreshold(event.threshold)})` : ''}
              </span>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close event details" className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-[rgba(148,163,184,0.16)] text-[#8b95a7] hover:text-[#f1f5f9]">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Manual Review / Ground Truth label control */}
        <div className="mb-3.5 rounded-md border border-[rgba(148,163,184,0.15)] bg-[#0c1017] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#8b95a7]">
              Analyst Ground-Truth Label
            </span>
            <div className="flex items-center gap-2">
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38bdf8]" />}
              <ReviewOutcomeBadge outcome={event.outcome} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void setGroundTruth(null)}
              className={`h-8 rounded-md border text-[12px] font-medium transition ${
                currentGt === null
                  ? 'border-[rgba(148,163,184,0.45)] bg-slate-500/20 text-[#f1f5f9]'
                  : 'border-[rgba(148,163,184,0.16)] bg-[#12161f] text-[#8b95a7] hover:text-[#f1f5f9]'
              }`}
            >
              Unreviewed
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void setGroundTruth(0)}
              className={`h-8 rounded-md border text-[12px] font-medium transition ${
                currentGt === 0
                  ? 'border-[rgba(16,185,129,0.5)] bg-emerald-500/15 text-[#6ee7b7]'
                  : 'border-[rgba(148,163,184,0.16)] bg-[#12161f] text-[#8b95a7] hover:border-[rgba(16,185,129,0.3)] hover:text-[#6ee7b7]'
              }`}
            >
              Normal (Benign)
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void setGroundTruth(1)}
              className={`h-8 rounded-md border text-[12px] font-medium transition ${
                currentGt === 1
                  ? 'border-[rgba(244,63,94,0.5)] bg-rose-500/15 text-[#fda4af]'
                  : 'border-[rgba(148,163,184,0.16)] bg-[#12161f] text-[#8b95a7] hover:border-[rgba(244,63,94,0.3)] hover:text-[#fda4af]'
              }`}
            >
              Suspicious (SQLi)
            </button>
          </div>
          {reviewErr && (
            <div role="alert" className="mt-2 text-[11.5px] text-rose-300">{reviewErr}</div>
          )}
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
        <ExplanationList items={event.explanation ?? []} isThreat={isThreat} modelId={event.model_id} source={event.source} />

        {event.log_line && (
          <div className="mt-2.5 rounded-md border border-[rgba(148,163,184,0.12)] bg-[#0c1017] p-2.5">
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#647084]">Access Log Entry</div>
            <code className="no-scrollbar block max-h-28 overflow-auto break-all font-mono text-[11px] text-[#94a3b8]">{event.log_line}</code>
          </div>
        )}
      </div>
    </div>
  )
}
