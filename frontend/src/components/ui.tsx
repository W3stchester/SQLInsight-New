import { useEffect, type ReactNode } from 'react'
import { AlertTriangle, Loader2, X } from 'lucide-react'

/** Single-elevation enterprise panel container. */
export function Card({
  children,
  className = '',
  hover = false,
}: {
  children: ReactNode
  className?: string
  hover?: boolean
}) {
  return (
    <div className={`panel ${hover ? 'panel-hover' : ''} ${className}`}>
      {children}
    </div>
  )
}

/** Section heading with clean title-case hierarchy and optional right-aligned slot. */
export function SectionHeader({
  eyebrow,
  title,
  subtitle,
  right,
}: {
  eyebrow?: string
  title: string
  subtitle?: string
  right?: ReactNode
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#647084]">
            {eyebrow}
          </div>
        )}
        <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-1 text-[12.5px] leading-[1.45] text-[#8b95a7]">
            {subtitle}
          </p>
        )}
      </div>
      {right}
    </div>
  )
}

/** Crisp rectangular status badge matching Sql-AiStudio verdict style. */
export function VerdictBadge({
  verdict,
  size = 'sm',
}: {
  verdict: string
  size?: 'sm' | 'lg'
}) {
  const isThreat = verdict === 'Suspicious'
  const pad =
    size === 'lg' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11.5px]'
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded font-semibold leading-normal whitespace-nowrap shrink-0 ${pad} ${
        isThreat
          ? 'bg-rose-500/15 text-rose-300'
          : 'bg-emerald-500/15 text-emerald-300'
      }`}
    >
      {isThreat ? 'Suspicious' : 'Normal'}
    </span>
  )
}

/** Loading skeleton block. */
export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-md bg-slate-400/10 ${className}`}
    />
  )
}

/** Quiet empty / connecting placeholder. */
export function EmptyState({
  icon,
  title,
  hint,
}: {
  icon?: ReactNode
  title: string
  hint?: string
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-9 text-center">
      {icon && <div className="text-[#647084]">{icon}</div>}
      <div className="text-[13px] font-medium text-[#cbd5e1]">{title}</div>
      {hint && <div className="text-[12px] text-[#8b95a7]">{hint}</div>}
    </div>
  )
}

/** Accessible dark confirmation dialog for destructive actions. */
export function ConfirmModal({
  open,
  title,
  description,
  items,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  busy = false,
  error = null,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  description: string
  items?: string[]
  confirmLabel?: string
  cancelLabel?: string
  busy?: boolean
  error?: string | null
  onConfirm: () => void
  onCancel: () => void
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, busy, onCancel])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      onClick={() => { if (!busy) onCancel() }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div
        className="w-full max-w-md rounded-[10px] border border-[rgba(148,163,184,0.24)] bg-[#12161f] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[rgba(244,63,94,0.35)] bg-rose-500/10 text-rose-400">
              <AlertTriangle className="h-4 w-4" />
            </span>
            <div>
              <h3 id="confirm-modal-title" className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
                {title}
              </h3>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[#94a3b8]">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-transparent text-[#8b95a7] transition hover:border-[rgba(148,163,184,0.18)] hover:text-[#f1f5f9] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {items && items.length > 0 && (
          <ul className="mt-4 space-y-1.5 rounded-md border border-[rgba(244,63,94,0.2)] bg-rose-500/[0.06] px-3.5 py-3 text-[12px] text-[#e2e8f0]">
            {items.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        )}

        {error && (
          <div role="alert" className="mt-3 rounded-md border border-[rgba(244,63,94,0.32)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="inline-flex h-9 items-center justify-center rounded-md border border-[rgba(148,163,184,0.22)] bg-[#141923] px-4 text-[12.5px] font-semibold text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.4)] hover:text-[#f1f5f9] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#e11d48] px-4 text-[12.5px] font-semibold text-white transition hover:bg-[#be123c] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

