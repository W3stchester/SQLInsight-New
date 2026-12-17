import { useMemo, useState } from 'react'
import { Inbox, ShieldAlert, ShieldCheck } from 'lucide-react'
import type { ScanEvent } from '../types'
import { absoluteTime, relativeTime, truncate } from '../lib/format'
import { Card, EmptyState, SectionHeader, Skeleton, VerdictBadge } from './ui'

type Filter = 'all' | 'Suspicious' | 'Normal'

export default function LiveFeed({
  events,
  ready,
  error,
}: {
  events: ScanEvent[] | null
  ready: boolean
  error: string | null
}) {
  const [filter, setFilter] = useState<Filter>('all')

  const filtered = useMemo(() => {
    if (!events) return []
    if (filter === 'all') return events
    return events.filter((e) => e.verdict === filter)
  }, [events, filter])

  return (
    <section id="feed">
      <Card className="p-5">
        <SectionHeader
          eyebrow="Real time"
          title="Live Detection Feed"
          subtitle="Auto-refreshing every 4 seconds · newest first."
          right={
            <div className="flex items-center gap-1 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] p-0.5 text-[12px]">
              {(['all', 'Suspicious', 'Normal'] as Filter[]).map((f) => (
                <button
                  type="button"
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`rounded px-2.5 py-1 font-medium capitalize whitespace-nowrap transition ${
                    filter === f
                      ? 'bg-[rgba(59,130,246,0.16)] font-semibold text-[#93c5fd]'
                      : 'text-[#8b95a7] hover:text-[#f1f5f9]'
                  }`}
                >
                  {f === 'all' ? 'All' : f}
                </button>
              ))}
            </div>
          }
        />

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
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-7 w-7" />}
            title="No events to show"
            hint="Run a scan above to generate detections."
          />
        ) : (
          <div className="scroll-thin max-h-[28rem] overflow-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[rgba(148,163,184,0.13)] text-[11.5px] font-semibold text-[#8b95a7]">
                  <th className="py-2 pr-3">Payload &amp; Pattern</th>
                  <th className="px-3 py-2">Verdict</th>
                  <th className="px-3 py-2 text-right">Confidence</th>
                  <th className="py-2 pl-3 text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((e) => (
                  <FeedRow key={e.id} event={e} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </section>
  )
}

function FeedRow({ event }: { event: ScanEvent }) {
  const isThreat = event.verdict === 'Suspicious'

  return (
    <tr className="border-t border-[rgba(148,163,184,0.08)] transition-colors hover:bg-slate-400/[0.05]">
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
            <code className="block max-w-[360px] truncate font-mono text-[12px] font-medium text-[#f1f5f9]">
              {truncate(event.query, 88)}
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
      <td className="px-3 py-2.5 text-right align-middle font-mono text-[12px] tabular-nums text-[#cbd5e1]">
        {(event.confidence * 100).toFixed(event.confidence < 0.01 ? 2 : 0)}%
      </td>
      <td
        className="py-2.5 pl-3 text-right align-middle font-mono text-[11.5px] tabular-nums text-[#8b95a7] whitespace-nowrap"
        title={absoluteTime(event.ts)}
      >
        {relativeTime(event.ts)}
      </td>
    </tr>
  )
}
