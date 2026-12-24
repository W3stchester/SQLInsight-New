import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  getDetectionSettings, getEvents, getHealth, getModel, getStats, postClearAll, postReset,
} from './lib/api'
import { TimeZoneProvider } from './lib/timezone'
import { useEventStream } from './lib/useEventStream'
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
  const [modelVersion, setModelVersion] = useState(0)

  const refreshDetectionSettings = useCallback(() => {
    getDetectionSettings()
      .then(setDetectionSettings)
      .catch(() => {})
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
  const fetchStats = useCallback(
    (signal: AbortSignal) => getStats(effectiveFilter, signal),
    [effectiveFilter],
  )
  const stats = usePolling(fetchStats, 0, filterKey)
  const fetchEvents = useCallback(
    (signal: AbortSignal) => getEvents(effectiveFilter, signal),
    [effectiveFilter],
  )
  const events = usePolling(fetchEvents, 0, filterKey)
  const model = usePolling(getModel, 30000)

  const handleScanned = useCallback(() => {
    stats.refresh()
    events.refresh()
  }, [stats.refresh, events.refresh])

  const handleModelChanged = useCallback(() => {
    model.refresh()
    stats.refresh()
    setModelVersion((v) => v + 1)
  }, [model.refresh, stats.refresh])

  useEventStream(handleScanned, { onModelUpdate: handleModelChanged })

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

  return (
    <TimeZoneProvider>
      <div className="app-bg grid min-h-dvh w-full grid-cols-1 grid-rows-[56px_1fr] lg:grid-cols-[248px_minmax(0,1fr)]">
        <Navbar
          health={health.data}
          healthError={health.error}
          activeTab={activeTab}
          onTabChange={handleTabChange}
          onClearAll={handleClearAll}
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
                  modelVersion={modelVersion}
                  onModelChanged={handleModelChanged}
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
      </div>
    </TimeZoneProvider>
  )
}
