import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle, CheckCircle2, FileSpreadsheet, FileText, Loader2, Play, Square, Upload, X,
} from 'lucide-react'
import { getMonitorStatus, postBatchScan, postMonitorAnalyze, postMonitorStart, postMonitorStop } from '../lib/api'
import { computeConfusionSummary, parseAndValidateCsvFile, toCsvChunk, type ParsedCsv } from '../lib/csv'
import type { BatchScanResponse, DetectionSettings, MonitorStatus, ScanEvent } from '../types'
import EvaluationProgress from './EvaluationProgress'
import { Card, SectionHeader, VerdictBadge } from './ui'

const MAX_CSV_ROWS = 200_000
const MAX_CSV_BYTES = 100 * 1024 * 1024 // 100 MB
const CHUNK_SIZE = 1000
const PREVIEW_LIMIT = 20

const SAMPLE_LOG = [
  '45.83.91.10 - - [18/Dec/2026:12:00:01 +0000] "GET /search?q=admin%27%20OR%20%271%27%3D%271%27-- HTTP/1.1" 200 512 "-" "sqlmap/1.7"',
  '192.168.1.14 - - [18/Dec/2026:12:00:04 +0000] "GET /products?q=blue%20running%20shoes HTTP/1.1" 200 1024 "-" "Mozilla/5.0"',
  '91.214.124.2 - - [18/Dec/2026:12:00:08 +0000] "GET /login?user=1%27%20UNION%20SELECT%20password%20FROM%20users-- HTTP/1.1" 200 256 "-" "curl/8.4.0"',
].join('\n')

export default function BatchAndLog({
  detectionSettings = null,
  onScanned,
}: {
  detectionSettings?: DetectionSettings | null
  onScanned?: () => void
}) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const [csvName, setCsvName] = useState<string | null>(null)
  const [validating, setValidating] = useState(false)
  const [parsed, setParsed] = useState<ParsedCsv | null>(null)
  const [batchLoading, setBatchLoading] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0, tp: 0, tn: 0, fp: 0, fn: 0 })
  const [cancelled, setCancelled] = useState(false)
  const [batchError, setBatchError] = useState<string | null>(null)
  const [batchResult, setBatchResult] = useState<BatchScanResponse | null>(null)

  const [logPath, setLogPath] = useState('logs/access.log')
  const [monitor, setMonitor] = useState<MonitorStatus | null>(null)
  const [monitorBusy, setMonitorBusy] = useState(false)
  const [logLines, setLogLines] = useState(SAMPLE_LOG)
  const [logLoading, setLogLoading] = useState(false)
  const [logMessage, setLogMessage] = useState<string | null>(null)
  const [logError, setLogError] = useState<string | null>(null)

  const refreshMonitor = useCallback(async () => {
    try { setMonitor(await getMonitorStatus()) } catch { /* ignore transient error */ }
  }, [])

  useEffect(() => {
    void refreshMonitor()
    const intervalMs = monitor?.running ? 1500 : 5000
    const id = window.setInterval(() => void refreshMonitor(), intervalMs)
    return () => {
      window.clearInterval(id)
    }
  }, [refreshMonitor, monitor?.running])

  useEffect(() => () => abortRef.current?.abort(), [])

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-selecting the same file after fixing it
    if (!file) return

    setCsvName(file.name)
    setBatchResult(null)
    setBatchError(null)
    setCancelled(false)
    setProgress({ done: 0, total: 0, tp: 0, tn: 0, fp: 0, fn: 0 })

    if (!file.name.toLowerCase().endsWith('.csv') && file.type && !file.type.includes('csv')) {
      setParsed(null)
      setBatchError(`Invalid file type "${file.name}". Please upload a .csv file.`)
      return
    }
    if (file.size === 0) {
      setParsed(null)
      setBatchError(`File "${file.name}" is empty (0 bytes).`)
      return
    }
    if (file.size > MAX_CSV_BYTES) {
      setParsed(null)
      setBatchError(`File is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Max size is 100 MB.`)
      return
    }

    setValidating(true)
    setParsed(null)
    try {
      const result = await parseAndValidateCsvFile(file, { maxRows: MAX_CSV_ROWS })
      setParsed(result)
      setBatchError(result.error)
    } catch (err) {
      setBatchError((err as Error).message || 'Could not read CSV file.')
    } finally {
      setValidating(false)
    }
  }

  function cancelBatchScan() {
    abortRef.current?.abort()
  }

  async function runBatchScan() {
    if (!parsed || parsed.error || parsed.queries.length === 0) return

    const controller = new AbortController()
    abortRef.current = controller
    const allQueries = parsed.queries
    const total = allQueries.length

    setBatchLoading(true)
    setBatchError(null)
    setCancelled(false)
    setBatchResult(null)
    setProgress({ done: 0, total, tp: 0, tn: 0, fp: 0, fn: 0 })

    let preview: ScanEvent[] = []
    let done = 0
    let attacks = 0
    let latSum = 0
    let tp = 0
    let tn = 0
    let fp = 0
    let fn = 0
    const t0 = performance.now()
    let lastRefresh = t0
    let didCancel = false

    try {
      for (let i = 0; i < total; i += CHUNK_SIZE) {
        if (controller.signal.aborted) {
          didCancel = true
          break
        }
        const chunk = allQueries.slice(i, i + CHUNK_SIZE)
        const chunkLabels = parsed.labels ? parsed.labels.slice(i, i + CHUNK_SIZE) : null
        const res = await postBatchScan(toCsvChunk(chunk, chunkLabels), controller.signal)
        done += res.total
        attacks += res.attacks
        latSum += res.avg_latency_ms * res.total
        if (res.confusion) {
          tp += res.confusion.tp
          tn += res.confusion.tn
          fp += res.confusion.fp
          fn += res.confusion.fn
        }
        preview = preview.concat(res.results).slice(-PREVIEW_LIMIT)

        setProgress({ done, total, tp, tn, fp, fn })
        setBatchResult({
          total: done,
          attacks,
          normal: done - attacks,
          attack_rate: done ? Number(((100 * attacks) / done).toFixed(1)) : 0,
          avg_latency_ms: done ? Number((latSum / done).toFixed(3)) : 0,
          elapsed_ms: Math.round(performance.now() - t0),
          confusion: computeConfusionSummary(tp, tn, fp, fn),
          truncated: done > preview.length,
          results: preview,
        })

        const now = performance.now()
        if (now - lastRefresh >= 2500) {
          lastRefresh = now
          onScanned?.()
        }
      }
    } catch (err) {
      if (controller.signal.aborted || (err as Error).name === 'AbortError') {
        didCancel = true
      } else {
        const msg = (err as Error).message || 'Batch scan failed'
        setBatchError(done > 0 ? `Stopped after ${done.toLocaleString()}/${total.toLocaleString()} rows: ${msg}` : msg)
      }
    } finally {
      abortRef.current = null
      setBatchLoading(false)
      setCancelled(didCancel)
      if (done > 0) onScanned?.()
    }
  }

  async function toggleMonitor() {
    setMonitorBusy(true)
    setLogError(null)
    try {
      const status = monitor?.running ? await postMonitorStop() : await postMonitorStart(logPath)
      setMonitor(status)
      if (status.last_error) setLogError(status.last_error)
    } catch (err) {
      setLogError((err as Error).message)
    } finally {
      setMonitorBusy(false)
    }
  }

  async function analyzeLogLines() {
    if (!logLines.trim()) return
    setLogLoading(true)
    setLogError(null)
    setLogMessage(null)
    try {
      const res = await postMonitorAnalyze(logLines)
      const skipped = res.skipped_duplicates ?? 0
      if (res.processed === 0 && skipped > 0) {
        setLogMessage(`No new lines - ${skipped} duplicate${skipped === 1 ? '' : 's'} skipped.`)
      } else {
        const dupNote = skipped > 0 ? ` - ${skipped} duplicate${skipped === 1 ? '' : 's'} skipped` : ''
        setLogMessage(`Parsed ${res.processed} new request${res.processed === 1 ? '' : 's'} - ${res.attacks} suspicious${dupNote}.`)
        onScanned?.()
      }
    } catch (err) {
      setLogError((err as Error).message || 'Failed to parse log lines')
    } finally {
      setLogLoading(false)
    }
  }

  const canScan = !!parsed && !parsed.error && parsed.queries.length > 0 && !batchLoading && !validating

  const activeModelName =
    detectionSettings?.available_models.find((m) => m.id === detectionSettings.default_model_id)?.name ??
    detectionSettings?.default_model_id ??
    'Logistic Regression'
  const activeThreshold = detectionSettings ? detectionSettings.default_threshold.toFixed(2) : '0.50'

  return (
    <section id="batch" className="scroll-mt-20 grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* CSV Batch Scan with pre-validation, shared progress bar & cancel */}
      <Card className="p-5">
        <SectionHeader
          eyebrow={`Bulk upload - ${activeModelName} (t=${activeThreshold})`}
          title="CSV Batch Scan"
          subtitle="Upload a single CSV (column: query/payload/input or first column, max 200,000 rows - 100 MB)."
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={(e) => void handleFileChange(e)} className="hidden" />
          <button
            type="button"
            disabled={batchLoading || validating}
            onClick={() => fileRef.current?.click()}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-[rgba(148,163,184,0.24)] bg-[#0c1017] px-3 text-[12.5px] font-medium text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.4)] hover:text-[#f1f5f9] disabled:opacity-45"
          >
            {validating ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38bdf8]" /> : <Upload className="h-3.5 w-3.5" />}
            <span className="max-w-[180px] truncate">{validating ? 'Validating CSV…' : (csvName ?? 'Choose CSV file')}</span>
          </button>

          {batchLoading ? (
            <button
              type="button"
              onClick={cancelBatchScan}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[rgba(244,63,94,0.45)] bg-rose-500/15 px-4 text-[12.5px] font-semibold text-rose-200 transition hover:bg-rose-500/25"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void runBatchScan()}
              disabled={!canScan}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-[rgba(147,197,253,0.25)] bg-[#3b82f6] px-4 text-[12.5px] font-semibold text-white transition hover:bg-[#2563eb] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Scan CSV</span>
            </button>
          )}
        </div>

        {parsed && !parsed.error && !batchLoading && !batchResult && (
          <div className="mt-3 flex items-center gap-2 rounded-md border border-[rgba(16,185,129,0.28)] bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>Ready to scan <strong>{parsed.queries.length.toLocaleString()}</strong> queries from {parsed.columnLabel}.</span>
          </div>
        )}

        {batchError && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-md border border-[rgba(244,63,94,0.35)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{batchError}</span>
          </div>
        )}

        {(batchLoading || cancelled) && progress.total > 0 && (
          <EvaluationProgress
            className="mt-3"
            done={progress.done}
            total={progress.total}
            busy={batchLoading}
            cancelled={cancelled}
            label={cancelled ? `Cancelled after ${progress.done.toLocaleString()} rows` : 'Scanning CSV rows…'}
            confusion={parsed?.hasLabelCol ? progress : null}
          />
        )}

        {batchResult ? (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-4 gap-2 text-center">
              <MiniStat label="Scanned" value={batchResult.total.toLocaleString()} />
              <MiniStat label="Attacks" value={batchResult.attacks.toLocaleString()} tone="bad" />
              <MiniStat label="Normal" value={batchResult.normal.toLocaleString()} tone="good" />
              <MiniStat label="Avg ms" value={batchResult.avg_latency_ms.toFixed(2)} />
            </div>
            {batchResult.confusion && (
              <div className="rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] p-2.5">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8b95a7]">
                  <span className="font-semibold text-[#cbd5e1]">
                    Labeled CSV Confusion ({batchResult.confusion.labeled_count.toLocaleString()} rows)
                  </span>
                  <span className="font-mono text-[#7dd3fc]">
                    {batchResult.confusion.f1 !== null ? `F1 ${batchResult.confusion.f1.toFixed(1)}%` : ''}
                    {batchResult.confusion.precision !== null ? ` · P ${batchResult.confusion.precision.toFixed(1)}%` : ''}
                    {batchResult.confusion.recall !== null ? ` · R ${batchResult.confusion.recall.toFixed(1)}%` : ''}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2 text-center">
                  <MiniStat label="TP" value={batchResult.confusion.tp.toLocaleString()} tone="good" />
                  <MiniStat label="TN" value={batchResult.confusion.tn.toLocaleString()} tone="good" />
                  <MiniStat label="FP" value={batchResult.confusion.fp.toLocaleString()} tone="bad" />
                  <MiniStat label="FN" value={batchResult.confusion.fn.toLocaleString()} tone="bad" />
                </div>
              </div>
            )}
            {batchResult.total > 8 && (
              <div className="text-[11px] text-[#8b95a7]">
                Previewing latest {Math.min(8, batchResult.results.length)} of {batchResult.total.toLocaleString()} scanned rows. KPIs include all rows.
              </div>
            )}
            <div className="scroll-thin max-h-40 overflow-auto rounded-md border border-[rgba(148,163,184,0.12)] bg-[#0c1017]">
              <table className="w-full text-left text-[11.5px]">
                <tbody>
                  {batchResult.results.slice(-8).reverse().map((r) => (
                    <tr key={r.id} className="border-t border-[rgba(148,163,184,0.08)] first:border-t-0">
                      <td className="max-w-[240px] truncate px-2.5 py-1.5 font-mono text-[#cbd5e1]">{r.query}</td>
                      <td className="px-2 py-1.5"><VerdictBadge verdict={r.verdict} /></td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[#8b95a7]">{(r.confidence * 100).toFixed(0)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : !batchLoading && (
          <div className="mt-4 flex flex-1 flex-col justify-center rounded-md border border-dashed border-[rgba(148,163,184,0.18)] bg-[#0c1017]/60 px-3.5 py-4 text-[12px] text-[#647084]">
            <span>Example CSV format:</span>
            <pre className="mt-2 overflow-x-auto whitespace-pre rounded bg-[#0e121a] px-3 py-2 font-mono text-[11.5px] leading-relaxed text-[#94a3b8]">
{`query
"admin' OR '1'='1"
"blue running shoes"`}
            </pre>
          </div>
        )}
      </Card>

      {/* Access Log Monitor */}
      <Card className="p-5">
        <SectionHeader
          eyebrow="Web server log"
          title="Access Log Monitor"
          subtitle="Tail a single Apache/Nginx access log file or paste log lines to inspect."
          right={
            <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-semibold ${monitor?.running ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-400/10 text-[#8b95a7]'}`}>
              <i className={`h-1.5 w-1.5 rounded-full ${monitor?.running ? 'bg-[#10b981]' : 'bg-[#647084]'}`} />
              {monitor?.running ? 'Monitoring' : 'Stopped'}
            </span>
          }
        />

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={logPath}
            onChange={(e) => setLogPath(e.target.value)}
            placeholder="logs/access.log"
            className="h-9 flex-1 rounded-md border border-[rgba(148,163,184,0.22)] bg-[#0c1017] px-3 font-mono text-[12px] text-[#f1f5f9] placeholder:text-[#647084] outline-none focus:border-[rgba(148,163,184,0.42)]"
          />
          <button
            type="button"
            onClick={() => void toggleMonitor()}
            disabled={monitorBusy}
            className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md border px-3.5 text-[12.5px] font-semibold transition ${
              monitor?.running
                ? 'border-[rgba(244,63,94,0.4)] bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                : 'border-[rgba(16,185,129,0.4)] bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
            }`}
          >
            {monitorBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : monitor?.running ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{monitor?.running ? 'Stop' : 'Start tail'}</span>
          </button>
        </div>

        {monitor && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[#647084]">
            <span>Lines: {monitor.lines_processed}</span>
            <span>Threats: {monitor.threats_found}</span>
            <span className="truncate">Path: {monitor.log_path}</span>
          </div>
        )}

        <div className="mt-3">
          <textarea
            value={logLines}
            onChange={(e) => setLogLines(e.target.value)}
            rows={4}
            wrap="off"
            spellCheck={false}
            className="scroll-thin w-full overflow-x-auto whitespace-pre rounded-md border border-[rgba(148,163,184,0.18)] bg-[#0c1017] p-2.5 font-mono text-[11px] leading-relaxed text-[#cbd5e1] outline-none focus:border-[rgba(148,163,184,0.38)]"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void analyzeLogLines()}
              disabled={logLoading || !logLines.trim()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.22)] bg-[#171d29] px-3 text-[12px] font-medium text-[#cbd5e1] transition hover:text-[#f1f5f9] disabled:opacity-45"
            >
              {logLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
              <span>Analyze log lines</span>
            </button>
            {logMessage && <span className="text-[11.5px] text-emerald-300">{logMessage}</span>}
            {logError && <span className="text-[11.5px] text-rose-300">{logError}</span>}
          </div>
        </div>
      </Card>
    </section>
  )
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  const color = tone === 'bad' ? 'text-rose-300' : tone === 'good' ? 'text-emerald-300' : 'text-[#f1f5f9]'
  return (
    <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] py-2">
      <div className={`font-mono text-base font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-[10.5px] text-[#647084]">{label}</div>
    </div>
  )
}
