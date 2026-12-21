import { useCallback, useEffect, useMemo, useState } from 'react'
import { KeyRound, Loader2, X } from 'lucide-react'
import {
  getDetectionSettings, getEvents, getHealth, getModel, getStats,
  hasAdminToken, postClearAll, postReset, setAdminToken, setUnauthorizedHandler, verifyAdminToken,
} from './lib/api'
import { TimeZoneProvider } from './lib/timezone'
import { usePolling } from './lib/usePolling'
import type { DetectionSettings, EventFilterParams, ReviewFilter } from './types'
import Navbar, { type AppTab } from './components/Navbar'
import Scanner from './components/Scanner'
import BatchAndLog from './components/BatchAndLog'
import KpiCards from './components/KpiCards'
import ThreatTimeline from './components/ThreatTimeline'
import AttackTypes from './components/AttackTypes'
import LiveFeed from './components/LiveFeed'
import ModelPerformance from './components/ModelPerformance'
import AlertTab, { clearAlertTabCache } from './components/AlertTab'
import Footer from './components/Footer'

function readInitialTab(): AppTab {
  const hash = window.location.hash.replace('#', '')
  if (hash === 'scan' || hash === 'scanner' || hash === 'batch') return 'scan'
  if (hash === 'model') return 'model'
  if (hash === 'alert' || hash === 'alerts') return 'alert'
  return 'dashboard'
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(readInitialTab)
  const [detectionSettings, setDetectionSettings] = useState<DetectionSettings | null>(null)
  const [filter, setFilter] = useState<EventFilterParams>({
    page: 1,
    page_size: 25,
    verdict: 'all',
    review: 'all',
    attack_type: 'all',
    source: 'all',
    min_risk: 0,
    q: '',
    hours: 0,
  })
  const [debouncedQ, setDebouncedQ] = useState('')
  const [resetKey, setResetKey] = useState(0)
  const [clearAllKey, setClearAllKey] = useState(0)

  // Optional ADMIN_TOKEN unlock state (token stays strictly in JS memory)
  const [isUnlocked, setIsUnlocked] = useState(() => hasAdminToken())
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [tokenInput, setTokenInput] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authErr, setAuthErr] = useState<string | null>(null)

  const refreshDetectionSettings = useCallback(() => {
    getDetectionSettings()
      .then(setDetectionSettings)
      .catch(() => {})
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAdminToken('')
      setIsUnlocked(false)
      setAuthModalOpen(true)
    })
    return () => setUnauthorizedHandler(null)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    getDetectionSettings(controller.signal)
      .then(setDetectionSettings)
      .catch(() => {})
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(filter.q ?? '')
    }, 250)
    return () => window.clearTimeout(timer)
  }, [filter.q])

  const handleFilterChange = useCallback((next: EventFilterParams) => {
    setFilter((prev) => {
      const searchChanged = (next.q ?? '') !== (prev.q ?? '')
      const facetsChanged =
        next.verdict !== prev.verdict ||
        next.review !== prev.review ||
        next.attack_type !== prev.attack_type ||
        next.source !== prev.source ||
        next.min_risk !== prev.min_risk ||
        next.hours !== prev.hours ||
        next.page_size !== prev.page_size
      return searchChanged || facetsChanged ? { ...next, page: 1 } : next
    })
  }, [])

  const handleQuickReviewFilter = useCallback((review: ReviewFilter) => {
    setFilter((prev) => ({
      ...prev,
      review: prev.review === review ? 'all' : review,
      page: 1,
    }))
    document.getElementById('feed')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const handleTabChange = useCallback((tab: AppTab) => {
    setActiveTab(tab)
    if (window.location.hash !== `#${tab}`) {
      window.history.replaceState(null, '', `#${tab}`)
    }
    window.scrollTo({ top: 0 })
  }, [])

  const effectiveFilter = useMemo<EventFilterParams>(
    () => ({ ...filter, q: debouncedQ }),
    [filter.page, filter.page_size, filter.verdict, filter.review, filter.attack_type, filter.source, filter.min_risk, filter.hours, debouncedQ],
  )
  const filterKey = JSON.stringify(effectiveFilter)

  const health = usePolling(getHealth, 10000)
  const authRequired = Boolean(health.data?.auth_required)
  const fetchStats = useCallback(
    (signal: AbortSignal) => getStats(effectiveFilter, signal),
    [effectiveFilter],
  )
  const stats = usePolling(fetchStats, 4000, filterKey)
  const fetchEvents = useCallback(
    (signal: AbortSignal) => getEvents(effectiveFilter, signal),
    [effectiveFilter],
  )
  const events = usePolling(fetchEvents, 4000, filterKey)
  const model = usePolling(getModel, 30000)

  const handleScanned = useCallback(() => {
    stats.refresh()
    events.refresh()
  }, [stats.refresh, events.refresh])

  const handleResetEvents = useCallback(async () => {
    const res = await postReset()
    setResetKey((k) => k + 1)
    setFilter((prev) => ({ ...prev, page: 1 }))
    stats.refresh()
    events.refresh()
    return { cleared: res.cleared }
  }, [stats.refresh, events.refresh])

  const handleClearAll = useCallback(async () => {
    const res = await postClearAll()
    clearAlertTabCache()
    setResetKey((k) => k + 1)
    setClearAllKey((k) => k + 1)
    setFilter((prev) => ({ ...prev, page: 1 }))
    stats.refresh()
    events.refresh()
    health.refresh()
    refreshDetectionSettings()
    return res
  }, [stats.refresh, events.refresh, health.refresh, refreshDetectionSettings])

  const handleLockOrUnlock = useCallback(() => {
    if (isUnlocked) {
      setAdminToken('')
      setIsUnlocked(false)
    } else {
      setAuthErr(null)
      setTokenInput('')
      setAuthModalOpen(true)
    }
  }, [isUnlocked])

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!tokenInput.trim()) {
      setAuthErr('Enter the admin token configured in ADMIN_TOKEN.')
      return
    }
    setAuthBusy(true)
    setAuthErr(null)
    try {
      const ok = await verifyAdminToken(tokenInput)
      if (!ok) {
        setAuthErr('Invalid admin token.')
        return
      }
      setIsUnlocked(true)
      setTokenInput('')
      setAuthModalOpen(false)
      setClearAllKey((k) => k + 1)
      refreshDetectionSettings()
    } catch (err) {
      setAuthErr((err as Error).message || 'Verification failed')
    } finally {
      setAuthBusy(false)
    }
  }

  return (
    <TimeZoneProvider>
      <div className="app-bg grid min-h-dvh w-full grid-cols-1 grid-rows-[56px_1fr] lg:grid-cols-[248px_minmax(0,1fr)]">
        <Navbar
          health={health.data}
          healthError={health.error}
          activeTab={activeTab}
          onTabChange={handleTabChange}
          onClearAll={handleClearAll}
          authRequired={authRequired}
          isUnlocked={isUnlocked}
          onLockOrUnlock={handleLockOrUnlock}
        />

        <div className="flex min-w-0 flex-col">
          <main id="top" className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col px-4 py-6 sm:px-6 lg:px-8">
            {/* Tab 1: Dashboard (Overview + Timeline & Types + Live Feed) */}
            {activeTab === 'dashboard' && (
              <div role="tabpanel" className="space-y-5">
                <section id="overview">
                  <KpiCards stats={stats.data} onQuickReviewFilter={handleQuickReviewFilter} />
                </section>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
                  <div className="lg:col-span-3">
                    <ThreatTimeline timeseries={stats.data?.timeseries ?? null} />
                  </div>
                  <div className="lg:col-span-2">
                    <AttackTypes data={stats.data?.by_type ?? null} />
                  </div>
                </div>

                <LiveFeed
                  events={events.data?.events ?? null}
                  totalCount={events.data?.total ?? null}
                  page={events.data?.page ?? filter.page ?? 1}
                  pageSize={events.data?.page_size ?? filter.page_size ?? 25}
                  totalPages={events.data?.total_pages ?? 1}
                  ready={events.ready}
                  loading={events.loading}
                  error={events.error}
                  filter={filter}
                  onFilterChange={handleFilterChange}
                  onResetEvents={handleResetEvents}
                  onEventUpdated={handleScanned}
                />
              </div>
            )}

            {/* Tab 2: Query Scan + Batch & Log (kept mounted so running batch scans persist across tab switches) */}
            <div
              role="tabpanel"
              hidden={activeTab !== 'scan'}
              className={activeTab === 'scan' ? 'space-y-5' : 'hidden'}
            >
              <Scanner
                key={resetKey}
                detectionSettings={detectionSettings}
                onScanned={handleScanned}
              />
              <BatchAndLog detectionSettings={detectionSettings} onScanned={handleScanned} />
            </div>

            {/* Tab 3: Model Lab */}
            {activeTab === 'model' && (
              <div role="tabpanel">
                <ModelPerformance
                  key={clearAllKey}
                  model={model.data}
                  detectionSettings={detectionSettings}
                  onDetectionSettingsChange={setDetectionSettings}
                />
              </div>
            )}

            {/* Tab 4: Alert (Email Notifications + SMTP + Delivery History) */}
            {activeTab === 'alert' && (
              <div role="tabpanel">
                <AlertTab key={clearAllKey} />
              </div>
            )}
          </main>

          <Footer health={health.data} model={model.data} />
        </div>

        {/* Optional ADMIN_TOKEN unlock dialog (only shown when ADMIN_TOKEN is set on the server) */}
        {authModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
            onClick={() => { if (!authBusy) setAuthModalOpen(false) }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-token-title"
          >
            <form
              onSubmit={(e) => void handleUnlockSubmit(e)}
              className="w-full max-w-sm rounded-[10px] border border-[rgba(148,163,184,0.24)] bg-[#12161f] p-5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[rgba(59,130,246,0.35)] bg-blue-500/10 text-[#60a5fa]">
                    <KeyRound className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 id="admin-token-title" className="text-[15px] font-semibold text-[#f1f5f9]">
                      Admin token required
                    </h3>
                    <p className="mt-1 text-[12px] text-[#94a3b8]">
                      Enter the <code className="font-mono text-[#cbd5e1]">ADMIN_TOKEN</code> value to access protected settings and actions. Kept in memory only.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => setAuthModalOpen(false)}
                  aria-label="Close admin token dialog"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-[#8b95a7] hover:text-[#f1f5f9]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <input
                type="password"
                autoFocus
                autoComplete="off"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Enter ADMIN_TOKEN"
                className="mt-4 h-10 w-full rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-3 font-mono text-[13px] text-[#f1f5f9] placeholder:text-[#647084] outline-none focus:border-[rgba(96,165,250,0.55)]"
              />

              {authErr && (
                <div role="alert" className="mt-2.5 rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
                  {authErr}
                </div>
              )}

              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => setAuthModalOpen(false)}
                  className="inline-flex h-9 items-center rounded-md border border-[rgba(148,163,184,0.22)] bg-[#141923] px-3.5 text-[12.5px] font-semibold text-[#cbd5e1] hover:text-[#f1f5f9]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#3b82f6] px-4 text-[12.5px] font-semibold text-white hover:bg-[#2563eb] disabled:opacity-50"
                >
                  {authBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Unlock</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </TimeZoneProvider>
  )
}
