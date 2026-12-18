import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FileSpreadsheet,
  FileText,
  Loader2,
  Play,
  Square,
  Upload,
} from 'lucide-react'
import {
  getMonitorStatus,
  postBatchScan,
  postMonitorAnalyze,
  postMonitorStart,
  postMonitorStop,
} from '../lib/api'
import type { BatchScanResponse, MonitorStatus } from '../types'
import { Card, SectionHeader, VerdictBadge } from './ui'

const SAMPLE_LOG = [
  '45.83.91.10 - - [18/Dec/2026:12:00:01 +0000] "GET /search?q=admin%27%20OR%20%271%27%3D%271%27-- HTTP/1.1" 200 512 "-" "sqlmap/1.7"',
  '192.168.1.14 - - [18/Dec/2026:12:00:04 +0000] "GET /products?q=blue%20running%20shoes HTTP/1.1" 200 1024 "-" "Mozilla/5.0"',
  '91.214.124.2 - - [18/Dec/2026:12:00:08 +0000] "GET /login?user=1%27%20UNION%20SELECT%20password%20FROM%20users-- HTTP/1.1" 200 256 "-" "curl/8.4.0"',
].join('\n')

export default function BatchAndLog({ onScanned }: { onScanned?: () => void }) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [csvName, setCsvName] = useState<string | null>(null)
  const [csvText, setCsvText] = useState('')
  const [batchLoading, setBatchLoading] = useState(false)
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
    try {
      setMonitor(await getMonitorStatus())
    } catch {
      // ignore transient error
    }
  }, [])

  useEffect(() => {
    void refreshMonitor()
    const id = window.setInterval(() => void refreshMonitor(), 5000)
    return () => window.clearInterval(id)
  }, [refreshMonitor])

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setCsvName(file.name)
    setBatchError(null)
    setBatchResult(null)
    setCsvText(await file.text())
  }

  async function runBatchScan() {
    if (!csvText.trim()) return
    setBatchLoading(true)
    setBatchError(null)
    try {
      const res = await postBatchScan(csvText)
      setBatchResult(res)
      onScanned?.()
    } catch (err) {
      setBatchError((err as Error).message || 'Batch scan failed')
    } finally {
      setBatchLoading(false)
    }
  }

  async function toggleMonitor() {
    setMonitorBusy(true)
    setLogError(null)
    try {
      const status = monitor?.running
        ? await postMonitorStop()
        : await postMonitorStart(logPath)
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
      setLogMessage(`Parsed ${res.processed} requests · ${res.attacks} suspicious flagged.`)
      onScanned?.()
    } catch (err) {
      setLogError((err as Error).message || 'Failed to parse log lines')
    } finally {
      setLogLoading(false)
    }
  }

  return (
    <section id="batch" className="scroll-mt-20 grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Simple CSV Batch Scan */}
      <Card className="p-5">
        <SectionHeader
          eyebrow="Bulk upload"
          title="CSV Batch Scan"
          subtitle="Upload a single CSV (column: query or first column, max 300 rows)."
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-[rgba(148,163,184,0.24)] bg-[#0c1017] px-3 text-[12.5px] font-medium text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.4)] hover:text-[#f1f5f9]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{csvName ? csvName : 'Choose CSV file'}</span>
          </button>
          <button
            type="button"
            onClick={() => void runBatchScan()}
            disabled={!csvText.trim() || batchLoading}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-[rgba(147,197,253,0.25)] bg-[#3b82f6] px-4 text-[12.5px] font-semibold text-white transition hover:bg-[#2563eb] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {batchLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5" />
            )}
            <span>{batchLoading ? 'Scanning…' : 'Scan CSV'}</span>
          </button>
        </div>

        {batchError && (
          <div className="mt-3 rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
            {batchError}
          </div>
        )}

        {batchResult ? (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-4 gap-2 text-center">
              <MiniStat label="Total" value={String(batchResult.total)} />
              <MiniStat label="Attacks" value={String(batchResult.attacks)} tone="bad" />
              <MiniStat label="Normal" value={String(batchResult.normal)} tone="good" />
              <MiniStat label="Avg ms" value={batchResult.avg_latency_ms.toFixed(2)} />
            </div>
            <div className="scroll-thin max-h-40 overflow-auto rounded-md border border-[rgba(148,163,184,0.12)] bg-[#0c1017]">
              <table className="w-full text-left text-[11.5px]">
                <tbody>
                  {batchResult.results.slice(0, 8).map((r) => (
                    <tr key={r.id} className="border-t border-[rgba(148,163,184,0.08)] first:border-t-0">
                      <td className="px-2.5 py-1.5 font-mono text-[#cbd5e1] truncate max-w-[240px]">
                        {r.query}
                      </td>
                      <td className="px-2 py-1.5">
                        <VerdictBadge verdict={r.verdict} />
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums text-[#8b95a7]">
                        {(r.confidence * 100).toFixed(0)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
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

      {/* Simple Access Log Monitor */}
      <Card className="p-5">
        <SectionHeader
          eyebrow="Web server log"
          title="Access Log Monitor"
          subtitle="Tail a single Apache/Nginx access log file or paste log lines to inspect."
          right={
            <span
              className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-semibold ${
                monitor?.running
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-slate-400/10 text-[#8b95a7]'
              }`}
            >
              <i
                className={`h-1.5 w-1.5 rounded-full ${
                  monitor?.running ? 'bg-[#10b981]' : 'bg-[#647084]'
                }`}
              />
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
            {monitorBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : monitor?.running ? (
              <Square className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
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
              {logLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
              <span>Analyze log lines</span>
            </button>
            {logMessage && (
              <span className="text-[11.5px] text-emerald-300">{logMessage}</span>
            )}
            {logError && (
              <span className="text-[11.5px] text-rose-300">{logError}</span>
            )}
          </div>
        </div>
      </Card>
    </section>
  )
}

function MiniStat({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: 'good' | 'bad'
}) {
  const color =
    tone === 'bad' ? 'text-rose-300' : tone === 'good' ? 'text-emerald-300' : 'text-[#f1f5f9]'
  return (
    <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] py-2">
      <div className={`font-mono text-base font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-[10.5px] text-[#647084]">{label}</div>
    </div>
  )
}
