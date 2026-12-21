import { useEffect, useState } from 'react'
import { AlertCircle, AlertTriangle, Check, Clock, Loader2, Mail, Plug, Send, SlidersHorizontal, Users } from 'lucide-react'
import { flushAlertDigest, saveAlertNotifications } from '../../lib/api'
import type { AlertSettings } from '../../types'
import { Card } from '../ui'
import {
  CARD_FOOTER_CLS, INPUT_CLS, LABEL_CLS, MultiSelectDropdown,
  PRIMARY_BTN_CLS, SOURCE_LABELS, ToggleSwitch,
} from './shared'

function sameStringSet(a: string[], b: string[]) {
  if (a.length !== b.length) return false
  const setB = new Set(b)
  return a.every((x) => setB.has(x))
}

export default function NotificationsCard({
  settings,
  recipients,
  onSettingsUpdated,
  onDigestFlushed,
  onFocusSmtp,
}: {
  settings: AlertSettings
  recipients: string[]
  onSettingsUpdated: (next: AlertSettings) => void
  onDigestFlushed: () => Promise<void>
  onFocusSmtp: () => void
}) {
  const [notifyEnabled, setNotifyEnabled] = useState(settings.notify_enabled)
  const [activeRecipients, setActiveRecipients] = useState<string[]>(settings.active_recipients)
  const [enabledSources, setEnabledSources] = useState<string[]>(settings.enabled_sources)
  const [minRisk, setMinRisk] = useState(settings.min_risk)
  const [cooldownSeconds, setCooldownSeconds] = useState(String(settings.cooldown_seconds ?? 60))
  const [digestEnabled, setDigestEnabled] = useState(Boolean(settings.digest_enabled))
  const [digestIntervalMinutes, setDigestIntervalMinutes] = useState(String(settings.digest_interval_minutes ?? 5))
  const [notifySaving, setNotifySaving] = useState(false)
  const [flushingDigest, setFlushingDigest] = useState(false)
  const [notifyMsg, setNotifyMsg] = useState<string | null>(null)
  const [notifyErr, setNotifyErr] = useState<string | null>(null)

  useEffect(() => {
    setNotifyEnabled(settings.notify_enabled)
    setActiveRecipients(settings.active_recipients)
    setEnabledSources(settings.enabled_sources)
    setMinRisk(settings.min_risk)
    setCooldownSeconds(String(settings.cooldown_seconds ?? 60))
    setDigestEnabled(Boolean(settings.digest_enabled))
    setDigestIntervalMinutes(String(settings.digest_interval_minutes ?? 5))
  }, [settings])

  useEffect(() => {
    setActiveRecipients((prev) => prev.filter((r) => recipients.includes(r)))
  }, [recipients])

  async function handleSave() {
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
      onSettingsUpdated(updated)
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
      await onDigestFlushed()
    } catch (err) {
      setNotifyErr((err as Error).message)
    } finally {
      setFlushingDigest(false)
    }
  }

  const smtpConfigured = settings.smtp_configured
  const allSources = settings.available_sources
  const isDirty = Boolean(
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
              onClick={onFocusSmtp}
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
                if (prev.includes(val)) return prev.length > 1 ? prev.filter((x) => x !== val) : prev
                return [...prev, val]
              })
            }
          />
        </div>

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
              <label htmlFor="alert-cooldown" className={LABEL_CLS}>Cooldown (seconds)</label>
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
              <label htmlFor="alert-digest-interval" className={LABEL_CLS}>Digest interval (minutes)</label>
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
        <button
          type="button"
          disabled={!smtpConfigured || notifySaving || !isDirty}
          onClick={() => void handleSave()}
          className={PRIMARY_BTN_CLS}
        >
          {notifySaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>Set</span>
        </button>
      </div>
    </Card>
  )
}
