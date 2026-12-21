import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, RefreshCw, Trash2 } from 'lucide-react'
import { absoluteTime, formatTimestamp } from '../../lib/format'
import { useTimeZone } from '../../lib/timezone'
import type { AlertLogItem } from '../../types'
import { Card } from '../ui'
import { KIND_LABELS, SOURCE_LABELS, StatusBadge } from './shared'

export default function AlertHistoryCard({
  items,
  total,
  page,
  pageSize,
  totalPages,
  status,
  loading,
  error,
  onStatusChange,
  onPageChange,
  onPageSizeChange,
  onRefresh,
  onRequestClear,
}: {
  items: AlertLogItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  status: string
  loading: boolean
  error: string | null
  onStatusChange: (next: string) => void
  onPageChange: (next: number) => void
  onPageSizeChange: (next: number) => void
  onRefresh: () => void
  onRequestClear: () => void
}) {
  const { timeZone } = useTimeZone()

  return (
    <Card className="p-5">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#647084]">
            Audit Log - SQLite
          </div>
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
            Alert Delivery History
          </h2>
          <p className="mt-0.5 text-[12px] text-[#8b95a7]">
            Tracks sent, failed, and cooldown-suppressed emails ({total.toLocaleString()} total).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter delivery history status"
            value={status}
            onChange={(e) => onStatusChange(e.target.value)}
            className="h-8 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2.5 text-[12px] text-[#cbd5e1] outline-none"
          >
            <option value="all">All statuses</option>
            <option value="sent">Sent</option>
            <option value="failed">Failed</option>
            <option value="suppressed">Suppressed</option>
          </select>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 text-[12px] text-[#cbd5e1] transition hover:text-[#f1f5f9] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={onRequestClear}
            disabled={loading || total === 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(244,63,94,0.28)] bg-rose-500/10 px-2.5 text-[12px] text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="mb-3 rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-md border border-[rgba(148,163,184,0.12)] bg-[#0c1017] px-4 py-8 text-center text-[12.5px] text-[#8b95a7]">
          No email alert activity recorded yet. Send a test email or trigger a detection rule to populate this log.
        </div>
      ) : (
        <>
          <div className="scroll-thin max-h-[22rem] overflow-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[rgba(148,163,184,0.13)] text-[11.5px] font-semibold text-[#8b95a7]">
                  <th className="py-2 pr-3">Status</th>
                  <th className="px-3 py-2">Type / Source</th>
                  <th className="px-3 py-2">Subject &amp; Details</th>
                  <th className="px-3 py-2">Recipients</th>
                  <th className="py-2 pl-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-t border-[rgba(148,163,184,0.08)]">
                    <td className="py-2.5 pr-3 align-top">
                      <StatusBadge status={item.status} />
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-medium text-[#e2e8f0]">{KIND_LABELS[item.kind] ?? item.kind}</div>
                      <div className="font-mono text-[11px] text-[#8b95a7]">{item.source ? (SOURCE_LABELS[item.source] ?? item.source) : '-'}</div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="max-w-[360px] truncate font-medium text-[#f1f5f9]" title={item.subject}>
                        {item.subject}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#8b95a7]">
                        {item.event_count > 1 && <span className="font-mono">{item.event_count.toLocaleString()} events</span>}
                        {item.risk_pct !== null && <span className="font-mono">Max risk {item.risk_pct.toFixed(1)}%</span>}
                        {item.error && <span className="max-w-[320px] truncate text-rose-300" title={item.error}>{item.error}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top font-mono text-[11px] text-[#94a3b8]">
                      {item.recipients.length > 0 ? item.recipients.join(', ') : '-'}
                    </td>
                    <td className="whitespace-nowrap py-2.5 pl-3 text-right align-top font-mono text-[11px] tabular-nums text-[#8b95a7]" title={absoluteTime(item.ts, timeZone)}>
                      {formatTimestamp(item.ts, timeZone)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[rgba(148,163,184,0.1)] pt-3 text-[11.5px] text-[#8b95a7]">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Showing{' '}
                <strong className="font-mono text-[#cbd5e1]">
                  {total === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(total, (page - 1) * pageSize + items.length)}
                </strong>{' '}
                of <strong className="font-mono text-[#cbd5e1]">{total.toLocaleString()}</strong> log{total === 1 ? '' : 's'}
              </span>
              <select
                aria-label="Alert logs per page"
                value={pageSize}
                onChange={(e) => onPageSizeChange(Number(e.target.value))}
                className="h-7 rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2 text-[11.5px] text-[#cbd5e1] outline-none"
              >
                <option value={10}>10 / page</option>
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="First history page"
                disabled={page <= 1 || loading}
                onClick={() => onPageChange(1)}
                className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Previous history page"
                disabled={page <= 1 || loading}
                onClick={() => onPageChange(Math.max(1, page - 1))}
                className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 font-mono text-[11.5px] text-[#cbd5e1]">
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                aria-label="Next history page"
                disabled={page >= totalPages || loading}
                onClick={() => onPageChange(Math.min(totalPages, page + 1))}
                className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Last history page"
                disabled={page >= totalPages || loading}
                onClick={() => onPageChange(totalPages)}
                className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </Card>
  )
}
