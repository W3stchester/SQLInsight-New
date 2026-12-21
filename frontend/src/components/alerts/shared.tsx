import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Users } from 'lucide-react'
import type { AlertLogItem, AlertSettings } from '../../types'

export const DEFAULT_SOURCES = ['scanner', 'csv-batch', 'log-import', 'log-monitor']

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  notify_enabled: false,
  active_recipients: [],
  enabled_sources: DEFAULT_SOURCES,
  min_risk: 50,
  cooldown_seconds: 60,
  digest_enabled: false,
  digest_interval_minutes: 5,
  pending_digest_count: 0,
  smtp_enabled: false,
  smtp_configured: false,
  smtp_host: 'smtp.gmail.com',
  smtp_port: 587,
  smtp_encryption: 'STARTTLS',
  smtp_username: '',
  password_set: false,
  password_encrypted: true,
  sender_email: '',
  recipients: [],
  available_sources: DEFAULT_SOURCES,
}

export interface AlertHistoryCache {
  items: AlertLogItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  status: string
}

let cachedSettings: AlertSettings | null = null
let cachedHistory: AlertHistoryCache | null = null

export const getCachedAlertSettings = () => cachedSettings
export const setCachedAlertSettings = (s: AlertSettings | null) => { cachedSettings = s }
export const getCachedAlertHistory = () => cachedHistory
export const setCachedAlertHistory = (h: AlertHistoryCache | null) => { cachedHistory = h }

export function clearAlertTabCache() {
  cachedSettings = null
  cachedHistory = null
}

export const SOURCE_LABELS: Record<string, string> = {
  scanner: 'Query Scan',
  'csv-batch': 'CSV Batch',
  'log-import': 'Log Import',
  'log-monitor': 'Log Monitor',
  manual: 'Manual Test',
}

export const KIND_LABELS: Record<string, string> = {
  detection: 'Detection',
  batch_summary: 'Batch Summary',
  digest: 'Digest',
  test: 'Test Email',
}

export const INPUT_CLS =
  'h-10 w-full rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-3 text-[13px] text-[#f1f5f9] placeholder:text-[#647084] outline-none transition focus:border-[rgba(96,165,250,0.55)] disabled:cursor-not-allowed disabled:opacity-50'

export const LABEL_CLS = 'mb-1.5 block text-[12.5px] font-medium text-[#cbd5e1]'

export const CARD_FOOTER_CLS =
  'mt-auto flex flex-wrap items-center justify-between gap-3 rounded-b-[9px] border-t border-[rgba(148,163,184,0.12)] bg-[#0f131b]/70 px-5 py-3.5'

export const PRIMARY_BTN_CLS =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-[#3b82f6] px-4 text-[12.5px] font-semibold text-white transition hover:bg-[#2563eb] disabled:cursor-not-allowed disabled:bg-[#2c4e8a] disabled:text-[#a7b6d1]'

export const SECONDARY_BTN_CLS =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.22)] bg-[#141923] px-4 text-[12.5px] font-semibold text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.4)] hover:text-[#f1f5f9] disabled:cursor-not-allowed disabled:border-[rgba(148,163,184,0.16)] disabled:bg-[#131822] disabled:text-[#828fa4]'

export function isValidEmail(v: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())
}

export function ToggleSwitch({
  checked, onChange, disabled = false, label,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
        checked
          ? 'border-[rgba(59,130,246,0.65)] bg-[#3b82f6]'
          : 'border-[rgba(148,163,184,0.22)] bg-[#1e2636]'
      } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  )
}

export function StatusBadge({ status }: { status: string }) {
  if (status === 'sent') {
    return (
      <span className="inline-flex items-center rounded border border-[rgba(16,185,129,0.3)] bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
        Sent
      </span>
    )
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center rounded border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-300">
        Failed
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded border border-[rgba(245,158,11,0.3)] bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
      Suppressed
    </span>
  )
}

export function MultiSelectDropdown({
  icon: Icon,
  label,
  summary,
  options,
  selected,
  disabled,
  emptyHint,
  onToggle,
}: {
  icon: typeof Users
  label: string
  summary: string
  options: Array<{ value: string; label: string }>
  selected: string[]
  disabled: boolean
  emptyHint: string
  onToggle: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [open])

  return (
    <div ref={boxRef} className="relative">
      <span className={LABEL_CLS}>{label}</span>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-3 text-[13px] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.36)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Icon className="h-4 w-4 shrink-0 text-[#647084]" />
        <span className="flex-1 truncate text-center text-[#94a3b8]">{summary}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-[#647084] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && !disabled && (
        <div className="absolute left-0 right-0 z-20 mt-1.5 rounded-md border border-[rgba(148,163,184,0.24)] bg-[#141923] p-1.5 shadow-xl">
          {options.length === 0 ? (
            <div className="px-2.5 py-2 text-[12px] text-[#647084]">{emptyHint}</div>
          ) : (
            options.map((opt) => {
              const checked = selected.includes(opt.value)
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onToggle(opt.value)}
                  className="flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-[12.5px] text-[#cbd5e1] transition hover:bg-slate-400/10"
                >
                  <span className="truncate">{opt.label}</span>
                  <span
                    className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${
                      checked
                        ? 'border-[#3b82f6] bg-[#3b82f6] text-white'
                        : 'border-[rgba(148,163,184,0.3)] bg-transparent'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3" strokeWidth={2.5} />}
                  </span>
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
