import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle, AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  Clock, Loader2, Lock, Mail, Plug, Plus, RefreshCw, Send, SlidersHorizontal, Trash2, Users, X,
} from 'lucide-react'
import {
  clearAlertHistory, flushAlertDigest, getAlertHistory, getAlertSettings,
  saveAlertNotifications, saveAlertSmtp, sendTestAlert,
} from '../lib/api'
import { absoluteTime, relativeTime } from '../lib/format'
import type { AlertLogItem, AlertSettings } from '../types'
import { Card, ConfirmModal } from './ui'

const DEFAULT_SOURCES = ['scanner', 'csv-batch', 'log-import', 'log-monitor']
const DEFAULT_SETTINGS: AlertSettings = {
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

let cachedSettings: AlertSettings | null = null
let cachedHistory: {
  items: AlertLogItem[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  status: string
} | null = null

export function clearAlertTabCache() {
  cachedSettings = null
  cachedHistory = null
}

const SOURCE_LABELS: Record<string, string> = {
  scanner: 'Query Scan',
  'csv-batch': 'CSV Batch',
  'log-import': 'Log Import',
  'log-monitor': 'Log Monitor',
  manual: 'Manual Test',
}

const KIND_LABELS: Record<string, string> = {
  detection: 'Detection',
  batch_summary: 'Batch Summary',
  digest: 'Digest',
  test: 'Test Email',
}

const INPUT_CLS =
  'h-10 w-full rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-3 text-[13px] text-[#f1f5f9] placeholder:text-[#647084] outline-none transition focus:border-[rgba(96,165,250,0.55)] disabled:cursor-not-allowed disabled:opacity-50'

const LABEL_CLS = 'mb-1.5 block text-[12.5px] font-medium text-[#cbd5e1]'

const CARD_FOOTER_CLS =
  'mt-auto flex flex-wrap items-center justify-between gap-3 rounded-b-[9px] border-t border-[rgba(148,163,184,0.12)] bg-[#0f131b]/70 px-5 py-3.5'

const PRIMARY_BTN_CLS =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-[#3b82f6] px-4 text-[12.5px] font-semibold text-white transition hover:bg-[#2563eb] disabled:cursor-not-allowed disabled:bg-[#2c4e8a] disabled:text-[#a7b6d1]'

const SECONDARY_BTN_CLS =
  'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.22)] bg-[#141923] px-4 text-[12.5px] font-semibold text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.4)] hover:text-[#f1f5f9] disabled:cursor-not-allowed disabled:border-[rgba(148,163,184,0.16)] disabled:bg-[#131822] disabled:text-[#828fa4]'

function ToggleSwitch({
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

function StatusBadge({ status }: { status: string }) {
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

function MultiSelectDropdown({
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

export default function AlertTab() {
  const smtpCardRef = useRef<HTMLDivElement | null>(null)
  const smtpHostRef = useRef<HTMLInputElement | null>(null)

  const [settings, setSettings] = useState<AlertSettings>(() => cachedSettings ?? DEFAULT_SETTINGS)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [highlightSmtp, setHighlightSmtp] = useState(false)

  // Card 1: Email Notifications state
  const [notifyEnabled, setNotifyEnabled] = useState(() => (cachedSettings ?? DEFAULT_SETTINGS).notify_enabled)
  const [activeRecipients, setActiveRecipients] = useState<string[]>(() => (cachedSettings ?? DEFAULT_SETTINGS).active_recipients)
  const [enabledSources, setEnabledSources] = useState<string[]>(() => (cachedSettings ?? DEFAULT_SETTINGS).enabled_sources)
  const [minRisk, setMinRisk] = useState(() => (cachedSettings ?? DEFAULT_SETTINGS).min_risk)
  const [cooldownSeconds, setCooldownSeconds] = useState(() => String((cachedSettings ?? DEFAULT_SETTINGS).cooldown_seconds ?? 60))
  const [digestEnabled, setDigestEnabled] = useState(() => Boolean((cachedSettings ?? DEFAULT_SETTINGS).digest_enabled))
  const [digestIntervalMinutes, setDigestIntervalMinutes] = useState(() => String((cachedSettings ?? DEFAULT_SETTINGS).digest_interval_minutes ?? 5))
  const [notifySaving, setNotifySaving] = useState(false)
  const [flushingDigest, setFlushingDigest] = useState(false)
  const [notifyMsg, setNotifyMsg] = useState<string | null>(null)
  const [notifyErr, setNotifyErr] = useState<string | null>(null)

  // Card 2: Email (SMTP) state
  const [smtpEnabled, setSmtpEnabled] = useState(() => (cachedSettings ?? DEFAULT_SETTINGS).smtp_enabled)
  const [smtpHost, setSmtpHost] = useState(() => (cachedSettings ?? DEFAULT_SETTINGS).smtp_host || 'smtp.gmail.com')
  const [smtpPort, setSmtpPort] = useState(() => String((cachedSettings ?? DEFAULT_SETTINGS).smtp_port || 587))
  const [smtpEncryption, setSmtpEncryption] = useState(() => (cachedSettings ?? DEFAULT_SETTINGS).smtp_encryption || 'STARTTLS')
  const [smtpUsername, setSmtpUsername] = useState(() => (cachedSettings ?? DEFAULT_SETTINGS).smtp_username || '')
  const [smtpPassword, setSmtpPassword] = useState('')
  const [senderEmail, setSenderEmail] = useState(() => (cachedSettings ?? DEFAULT_SETTINGS).sender_email || '')
  const [recipients, setRecipients] = useState<string[]>(() => (cachedSettings ?? DEFAULT_SETTINGS).recipients || [])
  const [newRecipient, setNewRecipient] = useState('')
  const [smtpSaving, setSmtpSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [smtpMsg, setSmtpMsg] = useState<string | null>(null)
  const [smtpErr, setSmtpErr] = useState<string | null>(null)

  // Card 3: Delivery History state
  const [history, setHistory] = useState<AlertLogItem[]>(() => (cachedHistory?.status === 'all' ? cachedHistory.items : []))
  const [historyTotal, setHistoryTotal] = useState(() => (cachedHistory?.status === 'all' ? cachedHistory.total : 0))
  const [historyPage, setHistoryPage] = useState(() => (cachedHistory?.status === 'all' ? cachedHistory.page : 1))
  const [historyPageSize, setHistoryPageSize] = useState(() => (cachedHistory?.status === 'all' ? cachedHistory.pageSize : 10))
  const [historyTotalPages, setHistoryTotalPages] = useState(() => (cachedHistory?.status === 'all' ? cachedHistory.totalPages : 1))
  const [historyStatus, setHistoryStatus] = useState('all')
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyErr, setHistoryErr] = useState<string | null>(null)
  const [clearHistoryOpen, setClearHistoryOpen] = useState(false)
  const [clearHistoryBusy, setClearHistoryBusy] = useState(false)
  const [clearHistoryErr, setClearHistoryErr] = useState<string | null>(null)

  const hydrate = (s: AlertSettings) => {
    cachedSettings = s
    setSettings(s)
    setNotifyEnabled(s.notify_enabled)
    setActiveRecipients(s.active_recipients)
    setEnabledSources(s.enabled_sources)
    setMinRisk(s.min_risk)
    setCooldownSeconds(String(s.cooldown_seconds ?? 60))
    setDigestEnabled(Boolean(s.digest_enabled))
    setDigestIntervalMinutes(String(s.digest_interval_minutes ?? 5))
    setSmtpEnabled(s.smtp_enabled)
    setSmtpHost(s.smtp_host || 'smtp.gmail.com')
    setSmtpPort(String(s.smtp_port || 587))
    setSmtpEncryption(s.smtp_encryption || 'STARTTLS')
    setSmtpUsername(s.smtp_username || '')
    setSenderEmail(s.sender_email || '')
    setRecipients(s.recipients || [])
    setSmtpPassword('')
  }

  const refreshSettings = useCallback(async () => {
    try {
      hydrate(await getAlertSettings())
    } catch {
      // Ignore background refresh errors
    }
  }, [])

  const loadHistory = useCallback(async (statusFilter: string, page = 1, pageSize = 10) => {
    setHistoryLoading(true)
    setHistoryErr(null)
    try {
      const res = await getAlertHistory({ page, page_size: pageSize, status: statusFilter })
      const resolvedPage = res.page ?? page
      const resolvedSize = res.page_size ?? pageSize
      const resolvedTotalPages = res.total_pages ?? 1
      cachedHistory = {
        items: res.items,
        total: res.total,
        page: resolvedPage,
        pageSize: resolvedSize,
        totalPages: resolvedTotalPages,
        status: statusFilter,
      }
      setHistory(res.items)
      setHistoryTotal(res.total)
      setHistoryPage(resolvedPage)
      setHistoryPageSize(resolvedSize)
      setHistoryTotalPages(resolvedTotalPages)
    } catch (err) {
      setHistoryErr((err as Error).message)
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    getAlertSettings(controller.signal)
      .then(hydrate)
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') setLoadError((err as Error).message)
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    void loadHistory(historyStatus, historyPage, historyPageSize)
  }, [historyStatus, historyPage, historyPageSize, loadHistory])

  function focusSmtpCard() {
    smtpCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightSmtp(true)
    window.setTimeout(() => smtpHostRef.current?.focus(), 200)
    window.setTimeout(() => setHighlightSmtp(false), 1600)
  }

  function addRecipient() {
    const email = newRecipient.trim()
    if (!email) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setSmtpErr(`Invalid email address: "${email}"`)
      return
    }
    if (recipients.some((r) => r.toLowerCase() === email.toLowerCase())) {
      setNewRecipient('')
      return
    }
    setRecipients((prev) => [...prev, email])
    setNewRecipient('')
    setSmtpErr(null)
  }

  function removeRecipient(email: string) {
    setRecipients((prev) => prev.filter((r) => r !== email))
    setActiveRecipients((prev) => prev.filter((r) => r !== email))
  }

  async function handleSaveNotifications() {
    const cooldownNum = Number(cooldownSeconds)
    const digestNum = Number(digestIntervalMinutes)
    if (!Number.isInteger(cooldownNum) || cooldownNum < 0 || cooldownNum > 86400) {
      setNotifyErr('Cooldown must be between 0 and 86400 seconds.')
      return
    }
    if (!Number.isInteger(digestNum) || digestNum < 1 || digestNum > 1440) {
      setNotifyErr('Digest interval must be between 1 and 1440 minutes.')
      return
    }
    setNotifySaving(true)
    setNotifyMsg(null)
    setNotifyErr(null)
    try {
      const updated = await saveAlertNotifications({
        notify_enabled: notifyEnabled,
        active_recipients: activeRecipients,
        enabled_sources: enabledSources,
        min_risk: minRisk,
        cooldown_seconds: cooldownNum,
        digest_enabled: digestEnabled,
        digest_interval_minutes: digestNum,
      })
      hydrate(updated)
      setNotifyMsg('Notification settings applied.')
    } catch (err) {
      setNotifyErr((err as Error).message)
    } finally {
      setNotifySaving(false)
    }
  }

  async function handleFlushDigest() {
    setFlushingDigest(true)
    setNotifyMsg(null)
    setNotifyErr(null)
    try {
      const res = await flushAlertDigest()
      setNotifyMsg(res.count > 0 ? `Digest processed (${res.count} event${res.count === 1 ? '' : 's'} - ${res.status}).` : 'No pending digest events.')
      await refreshSettings()
      await loadHistory(historyStatus, 1, historyPageSize)
    } catch (err) {
      setNotifyErr((err as Error).message)
    } finally {
      setFlushingDigest(false)
    }
  }

  async function handleSaveSmtp() {
    setSmtpSaving(true)
    setSmtpMsg(null)
    setSmtpErr(null)
    const portNum = Number(smtpPort)
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      setSmtpErr('Port must be a number between 1 and 65535.')
      setSmtpSaving(false)
      return
    }
    const pendingEmail = newRecipient.trim()
    const nextRecipients = [...recipients]
    if (pendingEmail && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(pendingEmail)) {
      if (!nextRecipients.some((r) => r.toLowerCase() === pendingEmail.toLowerCase())) {
        nextRecipients.push(pendingEmail)
      }
      setNewRecipient('')
    }

    try {
      const updated = await saveAlertSmtp({
        smtp_enabled: smtpEnabled,
        smtp_host: smtpHost.trim(),
        smtp_port: portNum,
        smtp_encryption: smtpEncryption,
        smtp_username: smtpUsername.trim(),
        smtp_password: smtpPassword || undefined,
        sender_email: senderEmail.trim(),
        recipients: nextRecipients,
      })
      hydrate(updated)
      setSmtpMsg('Email (SMTP) settings saved (password encrypted at rest).')
    } catch (err) {
      setSmtpErr((err as Error).message)
    } finally {
      setSmtpSaving(false)
    }
  }

  async function handleSendTest() {
    setTesting(true)
    setSmtpMsg(null)
    setSmtpErr(null)
    try {
      const res = await sendTestAlert()
      setSmtpMsg(`Test email sent to ${res.recipients.join(', ')}.`)
    } catch (err) {
      setSmtpErr((err as Error).message)
    } finally {
      setTesting(false)
      await loadHistory(historyStatus, 1, historyPageSize)
    }
  }

  async function handleConfirmClearHistory() {
    setClearHistoryBusy(true)
    setClearHistoryErr(null)
    try {
      await clearAlertHistory()
      cachedHistory = {
        items: [],
        total: 0,
        page: 1,
        pageSize: historyPageSize,
        totalPages: 1,
        status: historyStatus,
      }
      setHistory([])
      setHistoryTotal(0)
      setHistoryPage(1)
      setHistoryTotalPages(1)
      setClearHistoryOpen(false)
    } catch (err) {
      setClearHistoryErr((err as Error).message)
    } finally {
      setClearHistoryBusy(false)
    }
  }

  if (loadError) {
    return (
      <Card className="p-6">
        <div className="flex items-center gap-2 text-[13px] text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      </Card>
    )
  }

  const allSources = settings.available_sources
  const smtpConfigured = settings.smtp_configured
  const isValidEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim())
  const parsedPort = Number(smtpPort)
  const validPort = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
  const pendingEmail = newRecipient.trim()
  const effectiveRecipients =
    pendingEmail && isValidEmail(pendingEmail) && !recipients.some((r) => r.toLowerCase() === pendingEmail.toLowerCase())
      ? [...recipients, pendingEmail]
      : recipients
  const hasRequiredAuth = !smtpUsername.trim() || settings.password_set || smtpPassword.length > 0
  const canEnableSmtp = Boolean(
    smtpHost.trim() &&
    validPort &&
    isValidEmail(senderEmail) &&
    effectiveRecipients.length > 0 &&
    hasRequiredAuth,
  )
  const savedRecipients = settings.recipients ?? []
  const recipientsChanged =
    effectiveRecipients.length !== savedRecipients.length ||
    effectiveRecipients.some((r, i) => r !== savedRecipients[i])
  const isSmtpDirty = Boolean(
    smtpEnabled !== settings.smtp_enabled ||
    smtpHost.trim() !== (settings.smtp_host || '').trim() ||
    smtpPort.trim() !== String(settings.smtp_port || 587) ||
    smtpEncryption !== (settings.smtp_encryption || 'STARTTLS') ||
    smtpUsername.trim() !== (settings.smtp_username || '').trim() ||
    smtpPassword.length > 0 ||
    senderEmail.trim() !== (settings.sender_email || '').trim() ||
    recipientsChanged,
  )
  const sameStringSet = (a: string[], b: string[]) => {
    if (a.length !== b.length) return false
    const setB = new Set(b)
    return a.every((x) => setB.has(x))
  }
  const isNotifyDirty = Boolean(
    notifyEnabled !== settings.notify_enabled ||
    !sameStringSet(activeRecipients, settings.active_recipients ?? []) ||
    !sameStringSet(enabledSources, settings.enabled_sources ?? []) ||
    minRisk !== settings.min_risk ||
    cooldownSeconds.trim() !== String(settings.cooldown_seconds ?? 60) ||
    digestEnabled !== Boolean(settings.digest_enabled) ||
    digestIntervalMinutes.trim() !== String(settings.digest_interval_minutes ?? 5),
  )
  const sourcesSummary =
    enabledSources.length === allSources.length
      ? `All (${allSources.length})`
      : `${enabledSources.length} of ${allSources.length}`
  const recipientSummary =
    recipients.length === 0
      ? 'Recipients'
      : activeRecipients.length === 0 || activeRecipients.length === recipients.length
        ? `All (${recipients.length})`
        : `${activeRecipients.length} selected`

  return (
    <section id="alert" className="space-y-5">
      <div>
        <h1 className="text-[20px] font-bold tracking-[-0.025em] text-[#f1f5f9]">
          Email Alerts
        </h1>
        <p className="mt-1 text-[13px] text-[#8b95a7]">
          Configure encrypted SMTP credentials, anti-spam cooldown or digest mode, and review email delivery logs.
        </p>
      </div>

      <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-2">
        {/* Card 1: Email Notifications */}
        <Card className="flex h-full flex-col">
          <div className="flex flex-1 flex-col p-5">
            <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#141923] text-[#cbd5e1]">
                <Mail className="h-[18px] w-[18px]" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
                  Email Notifications
                </h2>
                <p className="truncate text-[12px] text-[#8b95a7]">
                  {settings.notify_enabled ? 'Enabled' : 'Disabled'} - {settings.digest_enabled ? `Digest (${settings.digest_interval_minutes ?? 5}m)` : `Cooldown (${settings.cooldown_seconds ?? 60}s)`} - Min risk {settings.min_risk}%
                </p>
              </div>
            </div>
            <ToggleSwitch
              checked={notifyEnabled}
              onChange={setNotifyEnabled}
              disabled={!smtpConfigured}
              label="Enable Email Notifications"
            />
          </div>

          {!smtpConfigured && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[rgba(245,158,11,0.3)] bg-[#1c1913] px-3.5 py-3">
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md border border-[rgba(245,158,11,0.35)] bg-amber-500/10 text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                </span>
                <p className="text-[12.5px] leading-relaxed text-[#e2e8f0]">
                  Email is not configured or enabled yet. Enable it in{' '}
                  <strong className="font-semibold text-white">Email (SMTP)</strong> to customize
                  recipients, event sources, and risk threshold.
                </p>
              </div>
              <button
                type="button"
                onClick={focusSmtpCard}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.28)] bg-[#161b25] px-3 text-[12px] font-semibold text-[#f1f5f9] transition hover:border-[rgba(148,163,184,0.45)]"
              >
                <Plug className="h-3.5 w-3.5" />
                <span>Open SMTP Settings</span>
              </button>
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <MultiSelectDropdown
              icon={Users}
              label="Alert recipients"
              summary={recipientSummary}
              options={recipients.map((r) => ({ value: r, label: r }))}
              selected={activeRecipients}
              disabled={!smtpConfigured}
              emptyHint="Add recipients in Email (SMTP)."
              onToggle={(val) =>
                setActiveRecipients((prev) =>
                  prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val],
                )
              }
            />
            <MultiSelectDropdown
              icon={SlidersHorizontal}
              label="Event sources"
              summary={sourcesSummary}
              options={allSources.map((s) => ({ value: s, label: SOURCE_LABELS[s] ?? s }))}
              selected={enabledSources}
              disabled={!smtpConfigured}
              emptyHint="No sources available."
              onToggle={(val) =>
                setEnabledSources((prev) => {
                  if (prev.includes(val)) {
                    return prev.length > 1 ? prev.filter((x) => x !== val) : prev
                  }
                  return [...prev, val]
                })
              }
            />
          </div>

          {/* Anti-spam Cooldown & Digest controls */}
          <div className="mt-4 rounded-lg border border-[rgba(148,163,184,0.13)] bg-[#0f131b] p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#f1f5f9]">
                  <Clock className="h-3.5 w-3.5 text-[#60a5fa]" />
                  <span>Anti-spam &amp; Digest Mode</span>
                </div>
                <p className="mt-0.5 text-[12px] text-[#8b95a7]">
                  Prevent alert storms with per-tag cooldown or batch detections into periodic summaries.
                </p>
              </div>
              <ToggleSwitch
                checked={digestEnabled}
                onChange={setDigestEnabled}
                disabled={!smtpConfigured}
                label="Enable Digest Mode"
              />
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="alert-cooldown" className={LABEL_CLS}>
                  Cooldown (seconds)
                </label>
                <input
                  id="alert-cooldown"
                  type="number"
                  min={0}
                  max={86400}
                  disabled={!smtpConfigured || digestEnabled}
                  value={cooldownSeconds}
                  onChange={(e) => setCooldownSeconds(e.target.value)}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="alert-digest-interval" className={LABEL_CLS}>
                  Digest interval (minutes)
                </label>
                <input
                  id="alert-digest-interval"
                  type="number"
                  min={1}
                  max={1440}
                  disabled={!smtpConfigured || !digestEnabled}
                  value={digestIntervalMinutes}
                  onChange={(e) => setDigestIntervalMinutes(e.target.value)}
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
            </div>

            {settings.pending_digest_count > 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[rgba(56,189,248,0.28)] bg-sky-500/10 px-3 py-2 text-[12px] text-[#bae6fd]">
                <span>
                  <strong className="font-mono">{settings.pending_digest_count}</strong> queued event{settings.pending_digest_count === 1 ? '' : 's'} waiting for next digest.
                </span>
                <button
                  type="button"
                  disabled={flushingDigest}
                  onClick={() => void handleFlushDigest()}
                  className="inline-flex h-7 items-center gap-1 rounded border border-[rgba(56,189,248,0.35)] bg-[#0c1017] px-2.5 text-[11.5px] font-medium text-[#7dd3fc] hover:text-white disabled:opacity-50"
                >
                  {flushingDigest ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                  <span>Send digest now</span>
                </button>
              </div>
            )}
          </div>

          <div className="mt-4 rounded-lg border border-[rgba(148,163,184,0.13)] bg-[#0f131b] p-4">
            <div className="text-[13.5px] font-semibold text-[#f1f5f9]">Minimum risk score</div>
            <p className="mt-0.5 text-[12px] text-[#8b95a7]">
              Send Email alerts only for suspicious detections from {minRisk}% to 100%.
            </p>
            <div className="mt-3.5 flex items-center gap-3">
              <input
                type="range"
                aria-label="Minimum risk score"
                min={50}
                max={100}
                step={1}
                disabled={!smtpConfigured}
                value={minRisk}
                onChange={(e) => setMinRisk(Number(e.target.value))}
                style={{ ['--range-pct' as string]: `${((minRisk - 50) / 50) * 100}%` }}
                className="range-slider flex-1 cursor-pointer"
              />
              <div className="flex h-9 w-[72px] shrink-0 items-center justify-center rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] font-mono text-[13px] font-semibold tabular-nums text-[#f1f5f9]">
                {minRisk} %
              </div>
            </div>
          </div>
          </div>

          <div className={CARD_FOOTER_CLS}>
            <div className="min-w-0 flex-1">
              {notifyMsg && (
                <div className="flex items-center gap-2 text-[12px] text-emerald-300">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>{notifyMsg}</span>
                </div>
              )}
              {notifyErr && (
                <div role="alert" className="flex items-center gap-2 text-[12px] text-rose-300">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{notifyErr}</span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={!smtpConfigured || notifySaving || !isNotifyDirty}
                onClick={() => void handleSaveNotifications()}
                className={PRIMARY_BTN_CLS}
              >
                {notifySaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Set</span>
              </button>
            </div>
          </div>
        </Card>

        {/* Card 2: Email (SMTP) */}
        <div
          ref={smtpCardRef}
          className={`flex h-full flex-col rounded-lg transition-shadow duration-300 ${highlightSmtp ? 'ring-2 ring-[#3b82f6]/60' : ''}`}
        >
          <Card className="flex h-full flex-col">
            <div className="flex flex-1 flex-col p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#141923] text-[#cbd5e1]">
                  <Mail className="h-[18px] w-[18px]" strokeWidth={1.8} />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
                    Email (SMTP)
                  </h2>
                  <p className="truncate text-[12px] text-[#8b95a7]">
                    {smtpEnabled ? 'Enabled' : 'Disabled'} - {recipients.length} recipient{recipients.length === 1 ? '' : 's'} - {settings.password_set ? (settings.password_encrypted ? 'Password encrypted' : 'Password saved') : 'Password not set'}
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={smtpEnabled}
                onChange={setSmtpEnabled}
                disabled={!canEnableSmtp && !smtpEnabled}
                label="Enable Email (SMTP)"
              />
            </div>

            {settings.password_decrypt_error && (
              <div className="mt-3 flex items-start gap-2 rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>Saved SMTP password could not be decrypted with the current secret key. Please re-enter and save it.</span>
              </div>
            )}

            <div className="mt-4 flex flex-1 flex-col gap-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-6">
                  <label htmlFor="smtp-host" className={LABEL_CLS}>SMTP hostname</label>
                  <input
                    ref={smtpHostRef}
                    id="smtp-host"
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="smtp.gmail.com"
                    className={INPUT_CLS}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="smtp-port" className={LABEL_CLS}>Port</label>
                  <input
                    id="smtp-port"
                    type="number"
                    min={1}
                    max={65535}
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(e.target.value)}
                    placeholder="587"
                    className={`${INPUT_CLS} font-mono tabular-nums`}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="smtp-enc" className={LABEL_CLS}>Encryption</label>
                  <select
                    id="smtp-enc"
                    value={smtpEncryption}
                    onChange={(e) => setSmtpEncryption(e.target.value)}
                    className={INPUT_CLS}
                  >
                    <option value="STARTTLS">STARTTLS</option>
                    <option value="SSL/TLS">SSL/TLS</option>
                    <option value="None">None</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="smtp-user" className={LABEL_CLS}>SMTP username</label>
                  <input
                    id="smtp-user"
                    autoComplete="off"
                    value={smtpUsername}
                    onChange={(e) => setSmtpUsername(e.target.value)}
                    placeholder="alerts@example.com"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label htmlFor="smtp-pass" className={LABEL_CLS}>
                    <span className="inline-flex items-center gap-1.5">
                      <span>App password</span>
                      {settings.password_set && settings.password_encrypted && (
                        <span className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-emerald-400">
                          <Lock className="h-3 w-3" />Fernet
                        </span>
                      )}
                    </span>
                  </label>
                  <input
                    id="smtp-pass"
                    type="password"
                    autoComplete="new-password"
                    value={smtpPassword}
                    onChange={(e) => setSmtpPassword(e.target.value)}
                    placeholder={settings.password_set ? 'Encrypted - leave blank to keep' : 'Enter app password'}
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="smtp-sender" className={LABEL_CLS}>Sender email</label>
                <input
                  id="smtp-sender"
                  type="email"
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="alerts@example.com"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="smtp-recipient" className={LABEL_CLS}>Recipient emails</label>
                <div className="flex gap-2">
                  <input
                    id="smtp-recipient"
                    type="email"
                    value={newRecipient}
                    onChange={(e) => setNewRecipient(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        addRecipient()
                      }
                    }}
                    placeholder="security@example.com"
                    className={INPUT_CLS}
                  />
                  <button
                    type="button"
                    onClick={addRecipient}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.22)] bg-[#141923] px-3.5 text-[12.5px] font-medium text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.4)] hover:text-[#f1f5f9]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </div>

                {recipients.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {recipients.map((email) => (
                      <span
                        key={email}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 py-1 font-mono text-[11.5px] text-[#cbd5e1]"
                      >
                        {email}
                        <button
                          type="button"
                          aria-label={`Remove ${email}`}
                          onClick={() => removeRecipient(email)}
                          className="text-[#647084] transition hover:text-rose-300"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

            </div>
            </div>

            <div className={CARD_FOOTER_CLS}>
              <div className="min-w-0 flex-1">
                {smtpMsg && (
                  <div className="flex items-center gap-2 text-[12px] text-emerald-300">
                    <Check className="h-3.5 w-3.5 shrink-0" />
                    <span>{smtpMsg}</span>
                  </div>
                )}
                {smtpErr && (
                  <div role="alert" className="flex items-center gap-2 text-[12px] text-rose-300">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{smtpErr}</span>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={smtpSaving || !isSmtpDirty}
                  onClick={() => void handleSaveSmtp()}
                  className={PRIMARY_BTN_CLS}
                >
                  {smtpSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Save email</span>
                </button>
                <button
                  type="button"
                  disabled={testing || recipients.length === 0 || !senderEmail.trim()}
                  onClick={() => void handleSendTest()}
                  className={SECONDARY_BTN_CLS}
                >
                  {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Send test</span>
                </button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Card 3: Email Delivery History */}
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
              Tracks sent, failed, and cooldown-suppressed emails ({historyTotal.toLocaleString()} total).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter delivery history status"
              value={historyStatus}
              onChange={(e) => {
                setHistoryStatus(e.target.value)
                setHistoryPage(1)
              }}
              className="h-8 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-2.5 text-[12px] text-[#cbd5e1] outline-none"
            >
              <option value="all">All statuses</option>
              <option value="sent">Sent</option>
              <option value="failed">Failed</option>
              <option value="suppressed">Suppressed</option>
            </select>
            <button
              type="button"
              onClick={() => void loadHistory(historyStatus, historyPage, historyPageSize)}
              disabled={historyLoading}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 text-[12px] text-[#cbd5e1] transition hover:text-[#f1f5f9] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setClearHistoryErr(null)
                setClearHistoryOpen(true)
              }}
              disabled={historyLoading || clearHistoryBusy || historyTotal === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(244,63,94,0.28)] bg-rose-500/10 px-2.5 text-[12px] text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {historyErr && (
          <div role="alert" className="mb-3 rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
            {historyErr}
          </div>
        )}

        {history.length === 0 ? (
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
                {history.map((item) => (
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
                    <td className="whitespace-nowrap py-2.5 pl-3 text-right align-top font-mono text-[11px] tabular-nums text-[#8b95a7]" title={absoluteTime(item.ts)}>
                      {relativeTime(item.ts)}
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
                  {historyTotal === 0 ? 0 : (historyPage - 1) * historyPageSize + 1}–{Math.min(historyTotal, (historyPage - 1) * historyPageSize + history.length)}
                </strong>{' '}
                of <strong className="font-mono text-[#cbd5e1]">{historyTotal.toLocaleString()}</strong> log{historyTotal === 1 ? '' : 's'}
              </span>
              <select
                aria-label="Alert logs per page"
                value={historyPageSize}
                onChange={(e) => {
                  setHistoryPageSize(Number(e.target.value))
                  setHistoryPage(1)
                }}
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
                disabled={historyPage <= 1 || historyLoading}
                onClick={() => setHistoryPage(1)}
                className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Previous history page"
                disabled={historyPage <= 1 || historyLoading}
                onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="px-2 font-mono text-[11.5px] text-[#cbd5e1]">
                Page {historyPage} / {historyTotalPages}
              </span>
              <button
                type="button"
                aria-label="Next history page"
                disabled={historyPage >= historyTotalPages || historyLoading}
                onClick={() => setHistoryPage((p) => Math.min(historyTotalPages, p + 1))}
                className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Last history page"
                disabled={historyPage >= historyTotalPages || historyLoading}
                onClick={() => setHistoryPage(historyTotalPages)}
                className="grid h-7 w-7 place-items-center rounded border border-[rgba(148,163,184,0.16)] bg-[#0c1017] text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.35)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          </>
        )}
      </Card>

      <ConfirmModal
        open={clearHistoryOpen}
        title="Clear alert delivery history?"
        description="This permanently deletes all recorded email delivery logs from SQLite."
        items={[
          `All ${historyTotal.toLocaleString()} delivery log entr${historyTotal === 1 ? 'y' : 'ies'} (sent, failed, and suppressed)`,
          'Your SMTP configuration and notification rules will remain intact',
        ]}
        confirmLabel="Clear history"
        busy={clearHistoryBusy}
        error={clearHistoryErr}
        onConfirm={() => void handleConfirmClearHistory()}
        onCancel={() => {
          setClearHistoryOpen(false)
          setClearHistoryErr(null)
        }}
      />
    </section>
  )
}
