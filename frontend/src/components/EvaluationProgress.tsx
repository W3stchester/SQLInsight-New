import { Loader2, X } from 'lucide-react'

export interface EvaluationProgressProps {
  done: number
  total: number
  label: string
  cancelled?: boolean
  busy?: boolean
  confusion?: { tp: number; tn: number; fp: number; fn: number } | null
  onCancel?: () => void
  className?: string
}

/** Shared live progress bar + optional TP/TN/FP/FN counter strip for chunked CSV scans and external evaluations. */
export default function EvaluationProgress({
  done,
  total,
  label,
  cancelled = false,
  busy = true,
  confusion = null,
  onCancel,
  className = '',
}: EvaluationProgressProps) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0
  const widthPct = total > 0 ? Math.min(100, Math.max(done > 0 ? 2 : 0, (done / total) * 100)) : 25

  return (
    <div className={`rounded-md border p-3 ${cancelled ? 'border-[rgba(245,158,11,0.28)]' : 'border-[rgba(56,189,248,0.22)]'} bg-[#0c1017] ${className}`}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#cbd5e1]">
          {busy && !cancelled && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38bdf8]" />}
          <span>{label}</span>
        </span>
        <div className="flex items-center gap-2.5">
          <span className="font-mono font-semibold tabular-nums text-[#7dd3fc]">
            {done.toLocaleString()}
            {total > 0 ? ` / ${total.toLocaleString()} (${pct}%)` : ''}
          </span>
          {busy && !cancelled && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-6 items-center gap-1 rounded border border-[rgba(244,63,94,0.4)] bg-rose-500/10 px-2 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/20"
            >
              <X className="h-3 w-3" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>

      <div
        className="h-2 w-full overflow-hidden rounded-sm bg-slate-400/15"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-sm transition-all duration-200 ${cancelled ? 'bg-amber-400' : 'bg-[#3b82f6]'}`}
          style={{ width: `${widthPct}%` }}
        />
      </div>

      {confusion && (confusion.tp + confusion.tn + confusion.fp + confusion.fn) > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10.5px] text-[#8b95a7]">
          <span className="text-[#6ee7b7]">TP: {confusion.tp.toLocaleString()}</span>
          <span className="text-[#6ee7b7]">TN: {confusion.tn.toLocaleString()}</span>
          <span className="text-[#fda4af]">FP: {confusion.fp.toLocaleString()}</span>
          <span className="text-[#fda4af]">FN: {confusion.fn.toLocaleString()}</span>
        </div>
      )}
    </div>
  )
}
