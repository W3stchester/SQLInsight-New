import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Download, Loader2, Play, Upload } from 'lucide-react'
import {
  evaluateExternalDatasetStream,
  getExternalBenchmarkResults,
  getExternalBenchmarks,
} from '../../lib/api'
import { formatIsoInTimeZone, getTimeZoneDisplayName } from '../../lib/format'
import { useTimeZone } from '../../lib/timezone'
import type {
  ExternalBenchmarkInfo,
  ExternalBenchmarkResultsResponse,
  ExternalEvalProgress,
  ExternalEvalResponse,
} from '../../types'
import EvaluationProgress from '../EvaluationProgress'
import { Metric } from './shared'

const SHORT_MODEL_NAMES: Record<string, string> = {
  logistic_regression: 'LogReg',
  complement_nb: 'Comp. NB',
  random_forest: 'Rand. Forest',
  xgboost: 'XGBoost',
  regex_baseline: 'Regex',
}

export default function ExternalDatasetPanel({
  modelId,
  threshold,
  modelChoices,
  refreshKey = 0,
}: {
  modelId: string
  threshold: number
  modelChoices: Array<{ id: string; name: string }>
  refreshKey?: number
}) {
  const { timeZone } = useTimeZone()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const [benchmarks, setBenchmarks] = useState<ExternalBenchmarkInfo[]>([])
  const [selectedBenchmarkId, setSelectedBenchmarkId] = useState('webinject2026_sqli')
  const [matrix, setMatrix] = useState<ExternalBenchmarkResultsResponse | null>(null)
  const [evalModelId, setEvalModelId] = useState(modelId)
  const [evalThreshold, setEvalThreshold] = useState(threshold)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ExternalEvalProgress | null>(null)
  const [cancelled, setCancelled] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ExternalEvalResponse | null>(null)

  useEffect(() => {
    setEvalModelId(modelId)
    setEvalThreshold(threshold)
  }, [modelId, threshold])

  useEffect(() => {
    const controller = new AbortController()
    getExternalBenchmarks(controller.signal)
      .then((res) => {
        setBenchmarks(res.benchmarks)
        if (res.benchmarks.length > 0 && !res.benchmarks.some((b) => b.id === selectedBenchmarkId)) {
          setSelectedBenchmarkId(res.benchmarks[0].id)
        }
      })
      .catch(() => {})
    getExternalBenchmarkResults(controller.signal)
      .then((res) => {
        if (res.datasets.length > 0) setMatrix(res)
      })
      .catch(() => {})
    return () => {
      controller.abort()
      abortRef.current?.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey])

  const selectedBenchmark = benchmarks.find((b) => b.id === selectedBenchmarkId) ?? benchmarks[0] ?? null

  function cancelEval() {
    abortRef.current?.abort()
  }

  async function runStream(options: { bundled_id?: string; file?: File }, fallbackErr: string) {
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setCancelled(false)
    setError(null)
    setResult(null)
    setProgress({ done: 0, total: 0, tp: 0, tn: 0, fp: 0, fn: 0 })
    try {
      const res = await evaluateExternalDatasetStream(
        { ...options, model_id: evalModelId, threshold: evalThreshold, tz: timeZone },
        (p) => setProgress(p),
        controller.signal,
      )
      setResult(res)
    } catch (err) {
      if (controller.signal.aborted || (err as Error).name === 'AbortError') {
        setCancelled(true)
      } else {
        setError((err as Error).message || fallbackErr)
      }
    } finally {
      abortRef.current = null
      setBusy(false)
    }
  }

  function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    void runStream({ file }, 'Failed to evaluate uploaded CSV')
  }

  function downloadReport() {
    if (!result) return
    const suffix = timeZone === 'UTC' ? 'utc' : 'tehran'
    const payload = {
      timezone: timeZone,
      exported_at: formatIsoInTimeZone(new Date(), timeZone),
      ...result,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `external-eval-${result.dataset.id}-${result.model_id}-${suffix}.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="space-y-5">
      <div className="panel space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[#f1f5f9]">
            External Dataset Testing
          </h3>
          <p className="mt-0.5 text-[12px] text-[#8b95a7]">
            Evaluate bundled independent benchmarks or upload a labeled CSV against frozen trained models without retraining or modifying stored events.
          </p>
        </div>
        {result && (
          <button
            type="button"
            onClick={downloadReport}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.22)] bg-[#0c1017] px-2.5 text-[11.5px] font-medium text-[#cbd5e1] transition hover:text-[#f1f5f9]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download JSON report</span>
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Model for external evaluation"
          value={evalModelId}
          onChange={(e) => setEvalModelId(e.target.value)}
          className="h-8 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 text-[12px] text-[#f1f5f9] outline-none"
        >
          {modelChoices.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>

        {benchmarks.length > 0 && (
          <select
            aria-label="Bundled external dataset"
            value={selectedBenchmarkId}
            onChange={(e) => setSelectedBenchmarkId(e.target.value)}
            className="h-8 max-w-[360px] rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 text-[12px] text-[#f1f5f9] outline-none"
          >
            {benchmarks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.rows.toLocaleString()})
              </option>
            ))}
          </select>
        )}

        <label className="flex items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 py-1 text-[11.5px] text-[#8b95a7]">
          <span>Threshold:</span>
          <input
            type="number"
            min={0.05}
            max={0.95}
            step={0.05}
            value={evalThreshold}
            onChange={(e) => setEvalThreshold(Math.max(0.05, Math.min(0.95, Number(e.target.value) || 0.5)))}
            className="w-12 bg-transparent font-mono text-[#f1f5f9] outline-none"
          />
        </label>

        {selectedBenchmark && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void runStream({ bundled_id: selectedBenchmark.id }, 'External evaluation failed')}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#3b82f6] px-3 text-[12px] font-semibold text-white transition hover:bg-[#2563eb] disabled:opacity-45"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>Run bundled ({selectedBenchmark.rows.toLocaleString()} rows)</span>
          </button>
        )}

        <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={handleUpload} className="hidden" />
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.24)] bg-[#0c1017] px-3 text-[12px] font-medium text-[#cbd5e1] transition hover:text-[#f1f5f9] disabled:opacity-45"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>Upload labeled CSV</span>
        </button>
      </div>

      {busy && progress && (
        <EvaluationProgress
          done={progress.done}
          total={progress.total}
          busy={busy}
          label="Evaluating rows in chunks (no row limit)…"
          confusion={progress}
          onCancel={cancelEval}
        />
      )}

      {cancelled && !busy && (
        <div className="rounded-md border border-[rgba(245,158,11,0.3)] bg-amber-500/10 px-3 py-2 text-[12px] text-amber-300">
          External evaluation cancelled by user.
        </div>
      )}

      {selectedBenchmark && (
        <div className="border-t border-[rgba(148,163,184,0.1)] pt-3 text-[12px] leading-relaxed text-[#8b95a7]">
          <strong className="text-[#cbd5e1]">{selectedBenchmark.name}</strong>
          <span aria-hidden="true" className="mx-1.5 text-[#334155]">·</span>
          <span>{selectedBenchmark.license}</span>
          <span aria-hidden="true" className="mx-1.5 text-[#334155]">·</span>
          <code className="font-mono text-[#7dd3fc]">{selectedBenchmark.doi}</code>
          <span aria-hidden="true" className="mx-1.5 text-[#334155]">·</span>
          <span className="font-mono tabular-nums text-[#cbd5e1]">
            {selectedBenchmark.positives.toLocaleString()} SQLi / {selectedBenchmark.negatives.toLocaleString()} benign
          </span>
          <span aria-hidden="true" className="mx-1.5 text-[#334155]">·</span>
          <span>
            Train overlap:{' '}
            <strong className="font-mono tabular-nums text-[#6ee7b7]">
              {selectedBenchmark.overlap_with_train} ({selectedBenchmark.overlap_pct}%)
            </strong>
          </span>
          <div className="mt-0.5 text-[11.5px] text-[#647084]">{selectedBenchmark.description}</div>
        </div>
      )}

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="space-y-3 border-t border-[rgba(148,163,184,0.12)] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8b95a7]">
            <span>
              Evaluated <strong className="font-mono text-[#cbd5e1]">{result.total.toLocaleString()}</strong> rows in{' '}
              <strong className="font-mono text-[#cbd5e1]">{result.elapsed_ms.toLocaleString()} ms</strong>
            </span>
            {result.exported_at && (
              <span className="font-mono">
                {formatIsoInTimeZone(result.exported_at, timeZone).replace('T', ' ')} ({getTimeZoneDisplayName(timeZone)})
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            <Metric label="Accuracy" value={`${result.accuracy.toFixed(1)}%`} />
            <Metric label="Precision" value={result.negatives > 0 ? `${result.precision.toFixed(1)}%` : '—'} />
            <Metric label="Recall" value={`${result.recall.toFixed(1)}%`} accent={result.recall >= 90 ? 'text-[#6ee7b7]' : 'text-amber-300'} />
            <Metric label="F1" value={result.negatives > 0 ? `${result.f1.toFixed(1)}%` : '—'} accent="text-[#7dd3fc]" />
            <Metric label="FPR" value={result.negatives > 0 ? `${result.fpr.toFixed(1)}%` : '—'} accent={result.fpr <= 5 ? 'text-[#6ee7b7]' : 'text-[#fda4af]'} />
            <Metric label="ROC-AUC" value={result.negatives > 0 ? `${result.roc_auc.toFixed(1)}%` : '—'} />
            <Metric label="Overlap" value={`${result.overlap_with_train}`} />
            <Metric label="Avg ms" value={`${result.avg_latency_ms.toFixed(2)}`} />
          </div>

          <div className="grid grid-cols-4 gap-2 text-center font-mono text-[12px]">
            <div className="rounded border border-[rgba(16,185,129,0.25)] bg-emerald-500/[0.06] py-1.5 text-[#6ee7b7]">TP: {result.tp.toLocaleString()}</div>
            <div className="rounded border border-[rgba(16,185,129,0.25)] bg-emerald-500/[0.06] py-1.5 text-[#6ee7b7]">TN: {result.tn.toLocaleString()}</div>
            <div className="rounded border border-[rgba(244,63,94,0.25)] bg-rose-500/[0.06] py-1.5 text-[#fda4af]">FP: {result.fp.toLocaleString()}</div>
            <div className="rounded border border-[rgba(244,63,94,0.25)] bg-rose-500/[0.06] py-1.5 text-[#fda4af]">FN: {result.fn.toLocaleString()}</div>
          </div>

          {result.by_category.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#8b95a7]">
              {result.by_category.map((c, idx) => (
                <span key={c.category} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  {idx > 0 && <span aria-hidden="true" className="mr-1.5 text-[#334155]">·</span>}
                  <span className="font-sans text-[#94a3b8]">{c.category}</span>
                  <span className="text-[#e2e8f0]">{c.correct}/{c.total} ({c.accuracy.toFixed(1)}%)</span>
                </span>
              ))}
            </div>
          )}

          {(result.sample_fp.length > 0 || result.sample_fn.length > 0) && (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {result.sample_fp.length > 0 && (
                <div className="rounded border border-[rgba(244,63,94,0.2)] bg-[#0c1017] p-2.5">
                  <div className="mb-1.5 text-[11px] font-semibold text-[#fda4af]">Sample False Positives ({result.sample_fp.length} shown)</div>
                  <div className="no-scrollbar max-h-40 space-y-1.5 overflow-auto">
                    {result.sample_fp.map((s, i) => (
                      <div key={i} className="border-t border-[rgba(148,163,184,0.08)] pt-1 first:border-t-0 first:pt-0">
                        <code className="block break-all font-mono text-[10.5px] text-[#cbd5e1]">{s.query}</code>
                        <span className="font-mono text-[10px] text-[#647084]">Risk {(s.confidence * 100).toFixed(1)}%{s.category ? ` · ${s.category}` : ''}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {result.sample_fn.length > 0 && (
                <div className="rounded border border-[rgba(245,158,11,0.2)] bg-[#0c1017] p-2.5">
                  <div className="mb-1.5 text-[11px] font-semibold text-amber-300">Sample False Negatives ({result.sample_fn.length} shown)</div>
                  <div className="no-scrollbar max-h-40 space-y-1.5 overflow-auto">
                    {result.sample_fn.map((s, i) => (
                      <div key={i} className="border-t border-[rgba(148,163,184,0.08)] pt-1 first:border-t-0 first:pt-0">
                        <code className="block break-all font-mono text-[10.5px] text-[#cbd5e1]">{s.query}</code>
                        <span className="font-mono text-[10px] text-[#647084]">Risk {(s.confidence * 100).toFixed(1)}%{s.category ? ` · ${s.category}` : ''}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      </div>

      {matrix && matrix.datasets.length > 0 && (
        <div className="panel overflow-hidden">
          <div className="border-b border-[rgba(148,163,184,0.1)] px-5 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[#f1f5f9]">
                Multi-Dataset Benchmark Matrix
              </h3>
              <span className="font-mono text-[11px] text-[#647084]">
                5 frozen models · t={matrix.threshold.toFixed(2)}
                {matrix.generated_at ? ` · ${formatIsoInTimeZone(matrix.generated_at, timeZone).replace('T', ' ')} (${getTimeZoneDisplayName(timeZone)})` : ''}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[#8b95a7]">
              Shows <strong className="text-[#cbd5e1]">F1</strong> (FPR underneath) for two-class datasets and <strong className="text-[#cbd5e1]">Recall</strong> for attack-only suites. Overlap measured against{' '}
              <code className="font-mono text-[#cbd5e1]">{matrix.train_dataset ?? 'Modified_SQL_Dataset.csv'}</code>.
            </p>
          </div>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[12px]">
              <thead>
                <tr className="border-b border-[rgba(148,163,184,0.1)] text-[11px] font-medium text-[#8b95a7]">
                  <th className="px-5 py-3">External Dataset</th>
                  <th className="px-3 py-3 text-right">Rows</th>
                  {matrix.models.map((m) => (
                    <th key={m.id} className="px-3 py-3 text-right">
                      {SHORT_MODEL_NAMES[m.id] ?? m.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.datasets.map((ds) => {
                  const isAgg = ds.kind === 'aggregate_external'
                  return (
                    <tr
                      key={ds.id}
                      className={`border-t border-[rgba(148,163,184,0.07)] transition-colors hover:bg-white/[0.02] ${isAgg ? 'bg-[#3b82f6]/[0.05]' : ''}`}
                    >
                      <td className="px-5 py-3">
                        <div className={`font-medium ${isAgg ? 'text-[#e0f2fe]' : 'text-[#e2e8f0]'}`}>
                          {ds.name}
                        </div>
                        <div className="font-mono text-[10.5px] text-[#647084]">
                          {ds.single_class ? 'Recall only · ' : ''}
                          {ds.positives.toLocaleString()} SQLi / {ds.negatives.toLocaleString()} benign
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#94a3b8]">
                        {ds.rows.toLocaleString()}
                      </td>
                      {matrix.models.map((m) => {
                        const cell = ds.models[m.id]
                        if (!cell) return <td key={m.id} className="px-3 py-3 text-right text-[#647084]">—</td>
                        const mainVal = ds.single_class ? cell.recall : cell.f1
                        const tone =
                          mainVal == null
                            ? 'text-[#647084]'
                            : mainVal >= 95
                              ? 'text-[#6ee7b7]'
                              : mainVal >= 85
                                ? 'text-[#cbd5e1]'
                                : 'text-[#fda4af]'
                        return (
                          <td key={m.id} className="px-3 py-3 text-right font-mono tabular-nums">
                            <div className={`font-semibold ${tone}`}>
                              {mainVal != null ? `${mainVal.toFixed(1)}%` : '—'}
                            </div>
                            <div className="text-[10px] text-[#647084]">
                              {ds.single_class
                                ? `FN ${cell.fn}`
                                : `FPR ${cell.fpr != null ? `${cell.fpr.toFixed(1)}%` : '—'}`}
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="border-t border-[rgba(148,163,184,0.08)] px-5 py-3 text-[11.5px] text-[#647084]">
            Key diagnostic: on <span className="text-[#94a3b8]">Web Attacks + CSIC 2010</span> multi-parameter form strings (<code>k=v&amp;k=v</code>), Logistic Regression accounts for most of its false positives, while XGBoost, Complement NB, and Random Forest stay well below 1% FPR.
          </div>
        </div>
      )}
    </div>
  )
}
