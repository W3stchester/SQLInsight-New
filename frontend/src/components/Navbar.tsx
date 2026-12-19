import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  Check,
  Cpu,
  LayoutDashboard,
  Loader2,
  Menu,
  RotateCcw,
  ScanLine,
  Server,
  Shield,
  X,
} from 'lucide-react'
import type { HealthResponse } from '../types'

export type AppTab = 'dashboard' | 'scan' | 'model' | 'alert'

export const APP_TABS: Array<{ id: AppTab; label: string; icon: typeof ScanLine }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'scan', label: 'Query Scan', icon: ScanLine },
  { id: 'model', label: 'Model Lab', icon: Cpu },
  { id: 'alert', label: 'Alert', icon: Bell },
]

type ResetState = 'idle' | 'resetting' | 'done' | 'error'

export default function Navbar({
  health,
  healthError,
  activeTab,
  onTabChange,
  onReset,
}: {
  health: HealthResponse | null
  healthError: string | null
  activeTab: AppTab
  onTabChange: (tab: AppTab) => void
  onReset: () => Promise<{ cleared: number }>
}) {
  const online = !!health && health.status === 'ok' && !healthError
  const [resetState, setResetState] = useState<ResetState>('idle')
  const [clearedCount, setClearedCount] = useState<number>(0)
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

  const handleReset = async () => {
    if (resetState !== 'idle') return
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)

    setResetState('resetting')
    const startedAt = Date.now()
    try {
      const res = await onReset()
      const elapsed = Date.now() - startedAt
      if (elapsed < 450) {
        await new Promise((r) => window.setTimeout(r, 450 - elapsed))
      }
      setClearedCount(res.cleared)
      setResetState('done')
      timerRef.current = window.setTimeout(() => {
        setResetState('idle')
        timerRef.current = null
      }, 2200)
    } catch (err) {
      console.error(err)
      setResetState('error')
      timerRef.current = window.setTimeout(() => {
        setResetState('idle')
        timerRef.current = null
      }, 2500)
    }
  }

  const resetDisabled = resetState === 'resetting'

  const resetButtonClasses =
    resetState === 'resetting'
      ? 'border-[rgba(59,130,246,0.5)] bg-[rgba(59,130,246,0.16)] text-[#93c5fd] cursor-wait'
      : resetState === 'done'
        ? 'border-[rgba(16,185,129,0.45)] bg-emerald-500/15 text-emerald-300 cursor-default'
        : resetState === 'error'
          ? 'border-[rgba(244,63,94,0.45)] bg-rose-500/15 text-rose-300 cursor-default'
          : 'border-[rgba(148,163,184,0.24)] bg-[#171d29] text-[#cbd5e1] hover:border-[rgba(244,63,94,0.4)] hover:bg-rose-500/10 hover:text-rose-300 active:scale-[0.98]'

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

        {/* Primary topbar action: Reset with clear busy/done/error feedback */}
        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleReset()}
            disabled={resetDisabled}
            aria-busy={resetState === 'resetting'}
            aria-live="polite"
            title="Clear all recorded detections (reset counters to zero)"
            className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-[12.5px] font-semibold transition ${resetButtonClasses}`}
          >
            {resetState === 'resetting' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : resetState === 'done' ? (
              <Check className="h-3.5 w-3.5" />
            ) : resetState === 'error' ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            <span>
              {resetState === 'resetting'
                ? 'Resetting…'
                : resetState === 'done'
                  ? clearedCount > 0
                    ? `Cleared (${clearedCount})`
                    : 'All clear'
                  : resetState === 'error'
                    ? 'Reset failed'
                    : 'Reset'}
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

        {/* Sidebar engine status card (existing health + model_loaded state) */}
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
    </>
  )
}
