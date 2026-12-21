import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  Check,
  Cpu,
  Globe,
  LayoutDashboard,
  Loader2,
  Lock,
  Menu,
  ScanLine,
  Server,
  Shield,
  Trash2,
  X,
} from 'lucide-react'
import { TIMEZONE_OPTIONS } from '../lib/format'
import { useTimeZone } from '../lib/timezone'
import type { ClearAllResponse, HealthResponse } from '../types'
import { ConfirmModal } from './ui'

export type AppTab = 'dashboard' | 'scan' | 'model' | 'alert'

export const APP_TABS: Array<{ id: AppTab; label: string; icon: typeof ScanLine }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'scan', label: 'Query Scan', icon: ScanLine },
  { id: 'model', label: 'Model Lab', icon: Cpu },
  { id: 'alert', label: 'Alert', icon: Bell },
]

type ClearState = 'idle' | 'clearing' | 'done' | 'error'

export default function Navbar({
  health,
  healthError,
  activeTab,
  onTabChange,
  onClearAll,
  authRequired = false,
  isUnlocked = true,
  onLockOrUnlock,
}: {
  health: HealthResponse | null
  healthError: string | null
  activeTab: AppTab
  onTabChange: (tab: AppTab) => void
  onClearAll: () => Promise<ClearAllResponse>
  authRequired?: boolean
  isUnlocked?: boolean
  onLockOrUnlock?: () => void
}) {
  const online = !!health && health.status === 'ok' && !healthError
  const { timeZone, setTimeZone } = useTimeZone()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [clearState, setClearState] = useState<ClearState>('idle')
  const [clearErr, setClearErr] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const timerRef = useRef<number | null>(null)
  const activeLabel = APP_TABS.find((t) => t.id === activeTab)?.label ?? 'Dashboard'

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const selectTab = (tab: AppTab) => {
    onTabChange(tab)
    setMenuOpen(false)
  }

  const handleConfirmClearAll = async () => {
    if (clearState === 'clearing') return
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    setClearState('clearing')
    setClearErr(null)
    try {
      await onClearAll()
      setConfirmOpen(false)
      setClearState('done')
      timerRef.current = window.setTimeout(() => {
        setClearState('idle')
        timerRef.current = null
      }, 2400)
    } catch (err) {
      setClearErr((err as Error).message || 'Clear all failed')
      setClearState('error')
    }
  }

  const clearButtonClasses =
    clearState === 'clearing'
      ? 'border-[rgba(244,63,94,0.45)] bg-rose-500/15 text-rose-300 cursor-wait'
      : clearState === 'done'
        ? 'border-[rgba(16,185,129,0.45)] bg-emerald-500/15 text-emerald-300 cursor-default'
        : 'border-[rgba(148,163,184,0.24)] bg-[#171d29] text-[#cbd5e1] hover:border-[rgba(244,63,94,0.45)] hover:bg-rose-500/10 hover:text-rose-300 active:scale-[0.98]'

  return (
    <>
      {/* Sticky 56px Topbar */}
      <header className="sticky top-0 z-30 col-span-full flex h-14 items-center justify-between gap-6 border-b border-[rgba(148,163,184,0.13)] bg-[#0e121a]/90 px-5 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Toggle navigation"
            aria-expanded={menuOpen}
            className="grid h-8 w-8 place-items-center rounded-md border border-transparent text-[#8b95a7] transition hover:border-[rgba(148,163,184,0.13)] hover:bg-[#171d29] hover:text-[#f1f5f9] lg:hidden"
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => selectTab('dashboard')}
            className="inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap text-[15px] font-bold tracking-[-0.025em] text-[#f1f5f9]"
          >
            <span className="grid h-[30px] w-[30px] place-items-center rounded-md bg-[#3b82f6] text-white">
              <Shield className="h-4 w-4" strokeWidth={2.2} />
            </span>
            <span>
              SQL<span className="font-semibold text-[#93c5fd]">-Sniffer</span>
            </span>
          </button>

          <span
            className="hidden h-5 w-px shrink-0 bg-[rgba(148,163,184,0.24)] sm:block"
            aria-hidden="true"
          />

          <div className="hidden items-center gap-1.5 truncate text-[13px] text-[#8b95a7] sm:flex">
            <span>Workspace</span>
            <span aria-hidden="true">/</span>
            <strong className="font-semibold text-[#f1f5f9]">{activeLabel}</strong>
          </div>
        </div>

        {/* Topbar actions: Timezone + optional Admin Lock + global Clear All */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#141923] px-2 sm:flex">
            <Globe className="h-3.5 w-3.5 shrink-0 text-[#8b95a7]" />
            <select
              aria-label="Display timezone"
              title="Timestamp display timezone"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
              className="h-[32px] bg-transparent pr-1 text-[11.5px] font-medium text-[#cbd5e1] outline-none"
            >
              {TIMEZONE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value} className="bg-[#0e121a] text-[#f1f5f9]">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          {authRequired && onLockOrUnlock && (
            <button
              type="button"
              onClick={onLockOrUnlock}
              title={isUnlocked ? 'Lock admin session' : 'Unlock admin actions'}
              className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[12px] font-semibold transition ${
                isUnlocked
                  ? 'border-[rgba(16,185,129,0.35)] bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-[rgba(245,158,11,0.35)] bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{isUnlocked ? 'Lock' : 'Unlock'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setClearErr(null)
              setClearState('idle')
              setConfirmOpen(true)
            }}
            disabled={clearState === 'clearing'}
            aria-live="polite"
            title="Delete all events, alert logs, SMTP password/settings, and reset global defaults"
            className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-[12.5px] font-semibold transition ${clearButtonClasses}`}
          >
            {clearState === 'clearing' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : clearState === 'done' ? (
              <Check className="h-3.5 w-3.5" />
            ) : clearState === 'error' ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            <span>
              {clearState === 'clearing'
                ? 'Clearing…'
                : clearState === 'done'
                  ? 'All cleared'
                  : 'Clear All'}
            </span>
          </button>
        </div>
      </header>

      {/* Mobile backdrop */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/60 backdrop-blur-[2px] lg:hidden"
          onClick={() => setMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* 248px Enterprise Left Sidebar */}
      <aside
        className={`fixed bottom-0 left-0 top-14 z-30 flex w-[248px] flex-col justify-between gap-3.5 border-r border-[rgba(148,163,184,0.13)] bg-[#0e121a] px-3 pb-3.5 pt-4 transition-transform duration-200 lg:sticky lg:top-14 lg:z-10 lg:h-[calc(100dvh-56px)] lg:translate-x-0 ${
          menuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="min-h-0 flex-1 overflow-y-auto scroll-thin">
          <p className="px-2.5 pb-2 pt-1 text-[11px] font-semibold tracking-[0.04em] text-[#647084]">
            Workspace
          </p>
          <nav className="flex flex-col gap-0.5" role="tablist" aria-label="Workspace tabs">
            {APP_TABS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => selectTab(id)}
                  className={`flex min-h-[38px] w-full items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 text-left text-[13.5px] transition ${
                    active
                      ? 'font-semibold text-[#f1f5f9]'
                      : 'font-medium text-[#8b95a7] hover:text-[#cbd5e1]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#60a5fa]' : 'text-[#647084]'
                    }`}
                    strokeWidth={active ? 2.1 : 1.8}
                  />
                  <span>{label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* Sidebar engine status card */}
        <div
          className="flex shrink-0 items-center gap-2.5 rounded-lg border border-[rgba(148,163,184,0.13)] bg-[#12161f] px-3 py-2.5 text-[#8b95a7]"
          title={
            online
              ? `Backend online - v${health?.version}`
              : 'Backend unreachable'
          }
        >
          <Server className="h-[15px] w-[15px] shrink-0 text-[#8b95a7]" />
          <div className="min-w-0">
            <strong className="block text-[12px] font-semibold text-[#cbd5e1]">
              SQL-Sniffer engine
            </strong>
            <span className="mt-0.5 inline-flex items-center gap-1.5 whitespace-nowrap text-[11.5px]">
              <i
                className={`inline-block h-[7px] w-[7px] rounded-full ${
                  online
                    ? 'bg-[#10b981] shadow-[0_0_0_3px_rgba(16,185,129,0.18)]'
                    : 'bg-rose-500'
                }`}
              />
              <span>
                {online ? 'Backend online' : 'Backend offline'} -{' '}
                {health?.model_loaded ? 'Model ready' : '—'}
              </span>
            </span>
          </div>
        </div>
      </aside>

      <ConfirmModal
        open={confirmOpen}
        title="Clear all application data?"
        description="This action permanently deletes all stored data and resets every configuration back to defaults:"
        items={[
          'All detection events and dashboard statistics',
          'All email alert delivery logs (history)',
          'Saved SMTP server settings, recipients, and encrypted password',
          'Notification rules, cooldown/digest queue, and timers',
          'Global default detection model and threshold (reset to Logistic Regression, t=0.50)',
          'Active Access Log Monitor will be stopped if running',
        ]}
        confirmLabel="Clear everything"
        busy={clearState === 'clearing'}
        error={clearErr}
        onConfirm={() => void handleConfirmClearAll()}
        onCancel={() => {
          setConfirmOpen(false)
          setClearErr(null)
          setClearState('idle')
        }}
      />
    </>
  )
}
