import type { ReactNode } from 'react'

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
