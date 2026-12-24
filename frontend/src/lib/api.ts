// Thin fetch wrappers around the SQL-Sniffer FastAPI backend.
import type {
  AlertHistoryResponse,
  AlertSettings,
  BatchScanResponse,
  ClearAllResponse,
  CustomTrainStatus,
  DetectionSettings,
  EventFilterParams,
  EventsResponse,
  ExternalBenchmarkInfo,
  ExternalBenchmarkResultsResponse,
  ExternalEvalResponse,
  HealthResponse,
  ModelResponse,
  MonitorStatus,
  ScanEvent,
  StatsResponse,
} from '../types'

function buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { ...extra }
}

// FastAPI returns `{ detail: "..." }`; fallback handles generic `{ error: "..." }`.
async function readError(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => null)) as { detail?: unknown; error?: string } | null
  if (typeof data?.detail === 'string' && data.detail) return data.detail
  if (Array.isArray(data?.detail) && data.detail.length > 0) {
    const first = data.detail[0] as { msg?: string }
    if (first?.msg) return first.msg
  }
  if (data?.error) return data.error
  return `${fallback} (HTTP ${res.status})`
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: buildHeaders({ Accept: 'application/json' }) })
  if (!res.ok) throw new Error(await readError(res, `Request failed for ${url}`))
  return (await res.json()) as T
}

function buildFilterParams(filter: EventFilterParams = {}, includePaging = true): URLSearchParams {
  const params = new URLSearchParams()
  if (includePaging) {
    if (filter.page && filter.page > 0) params.set('page', String(filter.page))
    if (filter.page_size && filter.page_size > 0) params.set('page_size', String(filter.page_size))
  }
  if (filter.verdict && filter.verdict !== 'all') params.set('verdict', filter.verdict)
  if (filter.attack_type && filter.attack_type !== 'all') params.set('attack_type', filter.attack_type)
  if (filter.source && filter.source !== 'all') params.set('source', filter.source)
  if (filter.min_risk && filter.min_risk > 0) params.set('min_risk', String(filter.min_risk))
  if (filter.q && filter.q.trim()) params.set('q', filter.q.trim())
  if (filter.hours && filter.hours > 0) params.set('hours', String(filter.hours))
  if (filter.review && filter.review !== 'all') params.set('review', filter.review)
  return params
}

export const getHealth = (signal?: AbortSignal) => getJson<HealthResponse>('/api/health', signal)

export function getStats(filter: EventFilterParams = {}, signal?: AbortSignal): Promise<StatsResponse> {
  const qs = buildFilterParams(filter, false).toString()
  return getJson<StatsResponse>(qs ? `/api/stats?${qs}` : '/api/stats', signal)
}

export const getModel = (signal?: AbortSignal) => getJson<ModelResponse>('/api/model', signal)

export const getDetectionSettings = (signal?: AbortSignal) =>
  getJson<DetectionSettings>('/api/settings/detection', signal)

export async function saveDetectionSettings(payload: {
  default_model_id: string
  default_threshold: number
}): Promise<DetectionSettings> {
  const res = await fetch('/api/settings/detection', {
    method: 'PUT',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to save detection settings'))
  return (await res.json()) as DetectionSettings
}

export function getEvents(filter: EventFilterParams = {}, signal?: AbortSignal): Promise<EventsResponse> {
  const params = buildFilterParams({ page: 1, page_size: 25, ...filter }, true)
  return getJson<EventsResponse>(`/api/events?${params.toString()}`, signal)
}

export async function patchEventReview(
  eventId: number,
  groundTruth: 0 | 1 | null,
): Promise<ScanEvent> {
  const res = await fetch(`/api/events/${eventId}/review`, {
    method: 'PATCH',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ ground_truth: groundTruth }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to update event review label'))
  return (await res.json()) as ScanEvent
}

export const getExternalBenchmarks = (signal?: AbortSignal) =>
  getJson<{ benchmarks: ExternalBenchmarkInfo[] }>('/api/model/external-benchmarks', signal)

export const getExternalBenchmarkResults = (signal?: AbortSignal) =>
  getJson<ExternalBenchmarkResultsResponse>('/api/model/external-benchmarks/results', signal)

export async function evaluateExternalDatasetStream(
  options: {
    file?: File
    bundled_id?: string
    model_id?: string
    threshold?: number
    tz?: string
  },
  onProgress: (p: { done: number; total: number; tp: number; tn: number; fp: number; fn: number }) => void,
  signal?: AbortSignal,
): Promise<ExternalEvalResponse> {
  const qs = new URLSearchParams()
  if (options.bundled_id) qs.set('bundled_id', options.bundled_id)
  if (options.model_id) qs.set('model_id', options.model_id)
  if (typeof options.threshold === 'number') qs.set('threshold', String(options.threshold))
  if (options.tz) qs.set('tz', options.tz)

  const res = await fetch(`/api/model/evaluate-external?${qs.toString()}`, {
    method: 'POST',
    headers: buildHeaders({
      Accept: 'application/x-ndjson',
      ...(options.file ? { 'Content-Type': 'text/csv; charset=utf-8' } : {}),
    }),
    body: options.file ? options.file : undefined,
    signal,
  })
  if (!res.ok) throw new Error(await readError(res, 'External dataset evaluation failed'))
  if (!res.body) throw new Error('Streaming response is not supported by this browser.')

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalResult: ExternalEvalResponse | null = null

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const raw of lines) {
      const line = raw.trim()
      if (!line) continue
      const msg = JSON.parse(line) as {
        type: 'progress' | 'result' | 'error'
        done?: number
        total?: number
        tp?: number
        tn?: number
        fp?: number
        fn?: number
        data?: ExternalEvalResponse
        detail?: string
      }
      if (msg.type === 'progress') {
        onProgress({
          done: msg.done ?? 0,
          total: msg.total ?? 0,
          tp: msg.tp ?? 0,
          tn: msg.tn ?? 0,
          fp: msg.fp ?? 0,
          fn: msg.fn ?? 0,
        })
      } else if (msg.type === 'error') {
        throw new Error(msg.detail || 'External dataset evaluation failed')
      } else if (msg.type === 'result' && msg.data) {
        finalResult = msg.data
      }
    }
  }

  const tail = buffer.trim()
  if (tail) {
    const msg = JSON.parse(tail) as { type: string; data?: ExternalEvalResponse; detail?: string }
    if (msg.type === 'error') throw new Error(msg.detail || 'External dataset evaluation failed')
    if (msg.type === 'result' && msg.data) finalResult = msg.data
  }

  if (!finalResult) throw new Error('Stream ended before evaluation results were received.')
  return finalResult
}

function buildExportUrl(format: 'csv' | 'json', filter: EventFilterParams = {}, timeZone?: string): string {
  const params = buildFilterParams(filter, false)
  params.set('format', format)
  if (timeZone) params.set('tz', timeZone)
  return `/api/events/export?${params.toString()}`
}

export async function downloadEventsExport(
  format: 'csv' | 'json',
  filter: EventFilterParams = {},
  timeZone: string = 'Asia/Tehran',
): Promise<void> {
  const res = await fetch(buildExportUrl(format, filter, timeZone), {
    headers: buildHeaders({ Accept: format === 'csv' ? 'text/csv' : 'application/json' }),
  })
  if (!res.ok) throw new Error(await readError(res, `Failed to export ${format.toUpperCase()}`))
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  const suffix = timeZone === 'UTC' ? 'utc' : 'tehran'
  link.href = url
  link.download = `sql-sniffer-events-${suffix}.${format}`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function postReset(signal?: AbortSignal): Promise<{ status: string; cleared: number }> {
  const res = await fetch('/api/reset', {
    method: 'POST',
    headers: buildHeaders({ Accept: 'application/json' }),
    signal,
  })
  if (!res.ok) throw new Error(await readError(res, 'Reset failed'))
  return (await res.json()) as { status: string; cleared: number }
}

export async function postClearAll(signal?: AbortSignal): Promise<ClearAllResponse> {
  const res = await fetch('/api/system/clear-all', {
    method: 'POST',
    headers: buildHeaders({ Accept: 'application/json' }),
    signal,
  })
  if (!res.ok) throw new Error(await readError(res, 'Clear all failed'))
  return (await res.json()) as ClearAllResponse
}

export async function postScan(
  query: string,
  options: { model_id?: string; threshold?: number; compare?: boolean } = {},
  signal?: AbortSignal,
): Promise<ScanEvent> {
  const res = await fetch('/api/scan', {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ query, ...options }),
    signal,
  })
  if (!res.ok) throw new Error(await readError(res, 'Scan failed'))
  return (await res.json()) as ScanEvent
}

export async function postBatchScan(csv: string, signal?: AbortSignal): Promise<BatchScanResponse> {
  const res = await fetch('/api/scan/batch', {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ csv }),
    signal,
  })
  if (!res.ok) throw new Error(await readError(res, 'Batch scan failed'))
  return (await res.json()) as BatchScanResponse
}

export const getMonitorStatus = (signal?: AbortSignal) => getJson<MonitorStatus>('/api/monitor/status', signal)

export async function postMonitorStart(logPath: string): Promise<MonitorStatus> {
  const res = await fetch('/api/monitor/start', {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ log_path: logPath }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to start monitor'))
  return (await res.json()) as MonitorStatus
}

export async function postMonitorStop(): Promise<MonitorStatus> {
  const res = await fetch('/api/monitor/stop', {
    method: 'POST',
    headers: buildHeaders({ Accept: 'application/json' }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to stop monitor'))
  return (await res.json()) as MonitorStatus
}

export async function postMonitorAnalyze(
  lines: string,
): Promise<{ processed: number; attacks: number; skipped_duplicates?: number }> {
  const res = await fetch('/api/monitor/analyze', {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ lines }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Log analysis failed'))
  return (await res.json()) as { processed: number; attacks: number; skipped_duplicates?: number }
}

export const getAlertSettings = (signal?: AbortSignal) =>
  getJson<AlertSettings>('/api/alerts/settings', signal)

export async function saveAlertSmtp(payload: {
  smtp_enabled: boolean
  smtp_host: string
  smtp_port: number
  smtp_encryption: string
  smtp_username: string
  smtp_password?: string
  clear_password?: boolean
  sender_email: string
  recipients: string[]
}): Promise<AlertSettings> {
  const res = await fetch('/api/alerts/smtp', {
    method: 'PUT',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to save SMTP settings'))
  return (await res.json()) as AlertSettings
}

export async function saveAlertNotifications(payload: {
  notify_enabled: boolean
  active_recipients: string[]
  enabled_sources: string[]
  min_risk: number
  cooldown_seconds: number
  digest_enabled: boolean
  digest_interval_minutes: number
}): Promise<AlertSettings> {
  const res = await fetch('/api/alerts/notifications', {
    method: 'PUT',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify(payload),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to save notification rules'))
  return (await res.json()) as AlertSettings
}

export async function sendTestAlert(recipient?: string): Promise<{ status: string; recipients: string[] }> {
  const res = await fetch('/api/alerts/test', {
    method: 'POST',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify(recipient ? { recipient } : {}),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to send test email'))
  return (await res.json()) as { status: string; recipients: string[] }
}

export function getAlertHistory(
  params: { page?: number; page_size?: number; status?: string } = {},
  signal?: AbortSignal,
): Promise<AlertHistoryResponse> {
  const qs = new URLSearchParams()
  if (params.page && params.page > 0) qs.set('page', String(params.page))
  if (params.page_size && params.page_size > 0) qs.set('page_size', String(params.page_size))
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  const suffix = qs.toString()
  return getJson<AlertHistoryResponse>(suffix ? `/api/alerts/history?${suffix}` : '/api/alerts/history', signal)
}

export async function clearAlertHistory(): Promise<{ status: string; cleared: number }> {
  const res = await fetch('/api/alerts/history', {
    method: 'DELETE',
    headers: buildHeaders({ Accept: 'application/json' }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to clear alert history'))
  return (await res.json()) as { status: string; cleared: number }
}

export async function flushAlertDigest(): Promise<{ status: string; count: number }> {
  const res = await fetch('/api/alerts/digest/flush', {
    method: 'POST',
    headers: buildHeaders({ Accept: 'application/json' }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to flush digest'))
  return (await res.json()) as { status: string; count: number }
}

export const getCustomTrainStatus = (signal?: AbortSignal) =>
  getJson<CustomTrainStatus>('/api/model/custom-train/status', signal)

export function startCustomTrainUpload(
  file: File,
  onUploadProgress: (loaded: number, total: number) => void,
  signal?: AbortSignal,
  profileName?: string,
): Promise<CustomTrainStatus> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const qs = new URLSearchParams({ filename: file.name || 'custom_dataset.csv' })
    const trimmedName = (profileName ?? '').trim()
    if (trimmedName) qs.set('name', trimmedName)
    xhr.open('POST', `/api/model/custom-train?${qs.toString()}`, true)
    xhr.setRequestHeader('Content-Type', 'text/csv; charset=utf-8')
    xhr.setRequestHeader('Accept', 'application/json')

    const onAbort = () => xhr.abort()
    if (signal) {
      if (signal.aborted) {
        reject(new DOMException('Upload aborted', 'AbortError'))
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort)
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onUploadProgress(ev.loaded, ev.total)
      }
    }

    xhr.onload = () => {
      cleanup()
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as CustomTrainStatus)
        } catch {
          reject(new Error('Invalid response from training server.'))
        }
        return
      }
      let msg = `Failed to start custom training (HTTP ${xhr.status})`
      try {
        const body = JSON.parse(xhr.responseText) as { detail?: string; error?: string }
        if (typeof body.detail === 'string' && body.detail) msg = body.detail
        else if (body.error) msg = body.error
      } catch {
        // ignore parse failure
      }
      reject(new Error(msg))
    }

    xhr.onerror = () => {
      cleanup()
      reject(new Error('Network error while uploading CSV.'))
    }

    xhr.onabort = () => {
      cleanup()
      reject(new DOMException('Upload aborted', 'AbortError'))
    }

    xhr.send(file)
  })
}

export async function cancelCustomTrain(): Promise<CustomTrainStatus> {
  const res = await fetch('/api/model/custom-train/cancel', {
    method: 'POST',
    headers: buildHeaders({ Accept: 'application/json' }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to cancel training'))
  return (await res.json()) as CustomTrainStatus
}

export async function activateTrainingProfile(profileId: string): Promise<CustomTrainStatus> {
  const res = await fetch(`/api/model/profiles/${encodeURIComponent(profileId)}/activate`, {
    method: 'POST',
    headers: buildHeaders({ Accept: 'application/json' }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to switch training profile'))
  return (await res.json()) as CustomTrainStatus
}

export async function renameTrainingProfile(profileId: string, name: string): Promise<CustomTrainStatus> {
  const res = await fetch(`/api/model/profiles/${encodeURIComponent(profileId)}`, {
    method: 'PUT',
    headers: buildHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
    body: JSON.stringify({ name }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to rename training profile'))
  return (await res.json()) as CustomTrainStatus
}

export async function deleteTrainingProfile(profileId: string): Promise<CustomTrainStatus> {
  const res = await fetch(`/api/model/profiles/${encodeURIComponent(profileId)}`, {
    method: 'DELETE',
    headers: buildHeaders({ Accept: 'application/json' }),
  })
  if (!res.ok) throw new Error(await readError(res, 'Failed to delete training profile'))
  return (await res.json()) as CustomTrainStatus
}

