import { useCallback, useState } from 'react'
import { getEvents, getHealth, getModel, getStats, postReset } from './lib/api'
import { usePolling } from './lib/usePolling'
import Navbar from './components/Navbar'
import Scanner from './components/Scanner'
import KpiCards from './components/KpiCards'
import ThreatTimeline from './components/ThreatTimeline'
import AttackTypes from './components/AttackTypes'
import LiveFeed from './components/LiveFeed'
import ModelPerformance from './components/ModelPerformance'
import Footer from './components/Footer'

export default function App() {
  // Live polling: stats + events every 4s. Health every 10s, model every 30s.
  const health = usePolling(getHealth, 10000)
  const stats = usePolling(getStats, 4000)
  const events = usePolling(
    useCallback((signal: AbortSignal) => getEvents(50, undefined, signal), []),
    4000,
  )
  const model = usePolling(getModel, 30000)
  const [resetKey, setResetKey] = useState(0)

  // Force-refresh stats + events immediately after a manual scan.
  const handleScanned = useCallback(() => {
    stats.refresh()
    events.refresh()
  }, [stats, events])

  // Clear all recorded detections, clear current scan result, then refresh the dashboard to zero.
  const handleReset = useCallback(async () => {
    const res = await postReset()
    setResetKey((k) => k + 1)
    stats.refresh()
    events.refresh()
    return { cleared: res.cleared }
  }, [stats, events])

  return (
    <div className="app-bg grid min-h-dvh w-full grid-cols-1 grid-rows-[56px_1fr] lg:grid-cols-[248px_minmax(0,1fr)]">
      <Navbar
        health={health.data}
        healthError={health.error}
        onReset={handleReset}
      />

      <div className="flex min-w-0 flex-col">
        <main
          id="top"
          className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col space-y-5 px-4 py-6 sm:px-6 lg:px-8"
        >
          <Scanner key={resetKey} onScanned={handleScanned} />

          <section id="overview">
            <KpiCards
              stats={stats.data}
              modelAccuracy={model.data?.headline.accuracy ?? null}
            />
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
            ready={events.ready}
            error={events.error}
          />

          <ModelPerformance model={model.data} />
        </main>

        <Footer health={health.data} model={model.data} />
      </div>
    </div>
  )
}
