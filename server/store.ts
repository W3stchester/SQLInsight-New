export interface StoredEvent {
  id: number
  ts: string
  query: string
  prediction: 0 | 1
  confidence: number
  verdict: 'Suspicious' | 'Normal'
  attack_type: string | null
  source_ip: string | null
  method: string | null
  path: string | null
  user_agent: string | null
  country: string | null
  region: string | null
  city: string | null
  lat: number | null
  lon: number | null
  source: string | null
  alerted: 0 | 1
  log_line?: string | null
}

let nextId = 1
const events: StoredEvent[] = []

function nowUtcIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export function insertEvent(event: Omit<StoredEvent, 'id' | 'ts'> & { ts?: string }): StoredEvent {
  const record: StoredEvent = {
    ...event,
    id: nextId++,
    ts: event.ts ?? nowUtcIso(),
  }
  events.push(record)
  return record
}

export function recentEvents(limit = 50, verdict?: string): StoredEvent[] {
  let list = events
  if (verdict === 'Suspicious' || verdict === 'Normal') {
    list = list.filter((e) => e.verdict === verdict)
  }
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 50))
  return list.slice(-safeLimit).reverse()
}

export function clearEvents(): number {
  const count = events.length
  events.length = 0
  nextId = 1
  return count
}

export function getStats() {
  const total = events.length
  let attacks = 0
  let alerts = 0

  const since24hMs = Date.now() - 24 * 60 * 60 * 1000
  const since24hIso = new Date(since24hMs).toISOString().replace(/\.\d{3}Z$/, 'Z')
  let attacks24h = 0

  const buckets = new Map<string, { attacks: number; normal: number }>()
  const typeCounts = new Map<string, number>()
  const countryCounts = new Map<string, number>()
  const ipCounts = new Map<string, { count: number; country: string | null }>()

  for (const e of events) {
    if (e.prediction === 1) {
      attacks++
      if (e.ts >= since24hIso) attacks24h++

      const atkType = e.attack_type || 'Unknown'
      typeCounts.set(atkType, (typeCounts.get(atkType) ?? 0) + 1)

      const country = e.country || 'Unknown'
      countryCounts.set(country, (countryCounts.get(country) ?? 0) + 1)

      const ip = e.source_ip || '?'
      const prevIp = ipCounts.get(ip)
      ipCounts.set(ip, {
        count: (prevIp?.count ?? 0) + 1,
        country: prevIp?.country ?? e.country ?? null,
      })
    }
    if (e.alerted === 1) alerts++

    if (e.ts >= since24hIso) {
      const b = e.ts.slice(0, 13)
      const prev = buckets.get(b) ?? { attacks: 0, normal: 0 }
      if (e.prediction === 1) prev.attacks++
      else prev.normal++
      buckets.set(b, prev)
    }
  }

  const normal = total - attacks
  const nowHour = new Date()
  nowHour.setUTCMinutes(0, 0, 0)

  const timeseries = []
  for (let i = 23; i >= 0; i--) {
    const dt = new Date(nowHour.getTime() - i * 3600 * 1000)
    const b = dt.toISOString().slice(0, 13)
    const counts = buckets.get(b) ?? { attacks: 0, normal: 0 }
    timeseries.push({
      bucket: `${b}:00Z`,
      hour: `${b.slice(-2)}:00`,
      attacks: counts.attacks,
      normal: counts.normal,
    })
  }

  const by_type = Array.from(typeCounts.entries())
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count)

  const by_country = Array.from(countryCounts.entries())
    .map(([country, count]) => ({ country, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10)

  const top_ips = Array.from(ipCounts.entries())
    .map(([ip, info]) => ({ ip, count: info.count, country: info.country ?? 'Unknown' }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)

  return {
    totals: {
      requests: total,
      attacks,
      normal,
      alerts,
      attack_rate: total ? Number(((100 * attacks) / total).toFixed(1)) : 0.0,
    },
    last_24h: { attacks: attacks24h },
    timeseries,
    by_type,
    by_country,
    top_ips,
  }
}
