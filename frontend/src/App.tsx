import { useCallback, useState } from 'react'
import { getEvents, getHealth, getModel, getStats, postReset } from './lib/api'
import { usePolling } from './lib/usePolling'
import type { EventFilterParams } from './types'
import Navbar from './components/Navbar'
import Scanner from './components/Scanner'
import BatchAndLog from './components/BatchAndLog'
import KpiCards from './components/KpiCards'
import ThreatTimeline from './components/ThreatTimeline'
import AttackTypes from './components/AttackTypes'
import LiveFeed from './components/LiveFeed'
import ModelPerformance from './components/ModelPerformance'
import Footer from './components/Footer'

export default function App() {
  const [filter, setFilter] = useState<EventFilterParams>({
    limit: 100,
    verdict: 'all',
    attack_type: 'all',
    min_risk: 0,
    q: '',
    hours: 0,
  })
  const [resetKey, setResetKey] = useState(0)

  const health = usePolling(getHealth, 10000)
  const stats = usePolling(getStats, 4000)
  const fetchEvents = useCallback(
    (signal: AbortSignal) => getEvents(filter, signal),
    [filter],
  )
  const events = usePolling(fetchEvents, 4000)
  const model = usePolling(getModel, 30000)

  const handleScanned = useCallback(() => {
    stats.refresh()
    events.refresh()
  }, [stats, events])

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

          <BatchAndLog onScanned={handleScanned} />

          <section id="overview" className="scroll-mt-20">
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
            filter={filter}
            onFilterChange={setFilter}
          />

          <ModelPerformance model={model.data} />
        </main>

        <Footer health={health.data} model={model.data} />
      </div>
    </div>
  )
}
