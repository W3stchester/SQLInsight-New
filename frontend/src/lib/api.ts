// Thin fetch wrappers around the SQL-Sniffer API.
// All paths are RELATIVE so they work seamlessly on the same origin.

import type {
  BatchScanResponse,
  EventFilterParams,
  EventsResponse,
  HealthResponse,
  ModelResponse,
  MonitorStatus,
  ScanEvent,
  StatsResponse,
} from '../types'

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!res.ok) {
    throw new Error(`Request failed (${res.status}) for ${url}`)
  }
  return (await res.json()) as T
}

function buildFilterParams(filter: EventFilterParams = {}): URLSearchParams {
  const params = new URLSearchParams()
  if (filter.limit) params.set('limit', String(filter.limit))
  if (filter.verdict && filter.verdict !== 'all') params.set('verdict', filter.verdict)
  if (filter.attack_type && filter.attack_type !== 'all') params.set('attack_type', filter.attack_type)
  if (filter.min_risk && filter.min_risk > 0) params.set('min_risk', String(filter.min_risk))
  if (filter.q && filter.q.trim()) params.set('q', filter.q.trim())
  if (filter.hours && filter.hours > 0) params.set('hours', String(filter.hours))
  return params
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return getJson<HealthResponse>('/api/health', signal)
}

export function getStats(signal?: AbortSignal): Promise<StatsResponse> {
  return getJson<StatsResponse>('/api/stats', signal)
}

export function getModel(signal?: AbortSignal): Promise<ModelResponse> {
  return getJson<ModelResponse>('/api/model', signal)
}

export function getEvents(
  filter: EventFilterParams = {},
  signal?: AbortSignal,
): Promise<EventsResponse> {
  const params = buildFilterParams({ limit: 100, ...filter })
  return getJson<EventsResponse>(`/api/events?${params.toString()}`, signal)
}

export function buildExportUrl(format: 'csv' | 'json', filter: EventFilterParams = {}): string {
  const params = buildFilterParams(filter)
  params.set('format', format)
  return `/api/events/export?${params.toString()}`
}

export async function postReset(signal?: AbortSignal): Promise<{ status: string; cleared: number }> {
  const res = await fetch('/api/reset', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!res.ok) {
    throw new Error(`Reset failed (${res.status})`)
  }
  return (await res.json()) as { status: string; cleared: number }
}

export async function postScan(
  query: string,
  signal?: AbortSignal,
): Promise<ScanEvent> {
  const res = await fetch('/api/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query }),
    signal,
  })
  if (!res.ok) {
    throw new Error(`Scan failed (${res.status})`)
  }
  return (await res.json()) as ScanEvent
}

export async function postBatchScan(csv: string): Promise<BatchScanResponse> {
  const res = await fetch('/api/scan/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ csv }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Batch scan failed (${res.status})`)
  }
  return data as BatchScanResponse
}

export function getMonitorStatus(signal?: AbortSignal): Promise<MonitorStatus> {
  return getJson<MonitorStatus>('/api/monitor/status', signal)
}

export async function postMonitorStart(logPath: string): Promise<MonitorStatus> {
  const res = await fetch('/api/monitor/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ log_path: logPath }),
  })
  if (!res.ok) throw new Error(`Failed to start monitor (${res.status})`)
  return (await res.json()) as MonitorStatus
}

export async function postMonitorStop(): Promise<MonitorStatus> {
  const res = await fetch('/api/monitor/stop', {
    method: 'POST',
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`Failed to stop monitor (${res.status})`)
  return (await res.json()) as MonitorStatus
}

export async function postMonitorAnalyze(lines: string): Promise<{ processed: number; attacks: number }> {
  const res = await fetch('/api/monitor/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ lines }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Log analysis failed (${res.status})`)
  }
  return data as { processed: number; attacks: number }
}
