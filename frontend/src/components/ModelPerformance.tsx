import { useEffect, useMemo, useState } from 'react'
import { AlertCircle, BrainCircuit, Check, CheckCircle2, Download, FlaskConical, Globe, Info, Loader2, ShieldCheck, Sliders } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { saveDetectionSettings } from '../lib/api'
import type { ConfusionMatrix, CurvePoint, DetectionSettings, ModelComparisonRow, ModelResponse } from '../types'
import { compactNumber } from '../lib/format'
import { Card, Skeleton } from './ui'

const MODEL_COLORS: Record<string, string> = {
  logistic_regression: '#38bdf8',
  linear_svm: '#a78bfa',
  complement_nb: '#f59e0b',
  random_forest: '#10b981',
  regex_baseline: '#f43f5e',
}

const CATEGORY_LABELS: Record<string, string> = {
  url_encoding: 'URL encoding',
  inline_comment: 'Inline comment',
  mixed_case: 'Mixed case',
  hex_char_encoding: 'Hex / CHAR',
  whitespace_bypass: 'Whitespace',
  benign: 'Benign',
}

const FIGURE_LABELS: Record<string, string> = {
  'roc_curve.png': 'ROC Curve',
  'pr_curve.png': 'PR Curve',
  'threshold_tuning.png': 'Threshold Tuning',
  'model_comparison.png': 'Model Comparison',
  'ablation_study.png': 'Ablation Study',
  'confusion_matrix_lr.png': 'Confusion Matrix (LR)',
}

const TOOLTIP_STYLE = {
  backgroundColor: '#0c1017',
  border: '1px solid rgba(148,163,184,0.25)',
  borderRadius: '6px',
  fontSize: '11px',
}

// Interpolate all model curves onto one shared x-axis (0..100%) for Recharts.
function mergeCurves(models: ModelComparisonRow[], key: 'roc_curve' | 'pr_curve') {
  const xs = Array.from({ length: 26 }, (_, i) => i / 25)
  const sample = (pts: CurvePoint[], tx: number) => {
    if (!pts.length) return 0
    if (tx <= pts[0].x) return Number((pts[0].y * 100).toFixed(2))
    const last = pts[pts.length - 1]
    if (tx >= last.x) return Number((last.y * 100).toFixed(2))
    for (let i = 1; i < pts.length; i++) {
      if (tx <= pts[i].x) {
        const p = pts[i - 1], c = pts[i]
        const t = c.x > p.x ? (tx - p.x) / (c.x - p.x) : 0
        return Number(((p.y + t * (c.y - p.y)) * 100).toFixed(2))
      }
    }
    return Number((last.y * 100).toFixed(2))
  }
  return xs.map((x) => {
    const row: Record<string, number> = { x: Math.round(x * 100) }
    for (const m of models) row[m.id] = sample(m[key], x)
    return row
  })
}

export default function ModelPerformance({
  model,
  detectionSettings = null,
  onDetectionSettingsChange,
}: {
  model: ModelResponse | null
  detectionSettings?: DetectionSettings | null
  onDetectionSettingsChange?: (next: DetectionSettings) => void
}) {
  const comparison = model?.comparison ?? []
  const rocData = useMemo(() => (comparison.length ? mergeCurves(comparison, 'roc_curve') : []), [comparison])
  const prData = useMemo(() => (comparison.length ? mergeCurves(comparison, 'pr_curve') : []), [comparison])

  const [defaultModelId, setDefaultModelId] = useState(detectionSettings?.default_model_id ?? 'logistic_regression')
  const [defaultThreshold, setDefaultThreshold] = useState(detectionSettings?.default_threshold ?? 0.5)
  const [savingEngine, setSavingEngine] = useState(false)
  const [engineMsg, setEngineMsg] = useState<string | null>(null)
  const [engineErr, setEngineErr] = useState<string | null>(null)

  useEffect(() => {
    if (!detectionSettings) return
    setDefaultModelId(detectionSettings.default_model_id)
    setDefaultThreshold(detectionSettings.default_threshold)
  }, [detectionSettings?.default_model_id, detectionSettings?.default_threshold])

  const modelChoices = detectionSettings?.available_models ?? [
    { id: 'logistic_regression', name: 'Logistic Regression' },
    { id: 'linear_svm', name: 'Linear SVM' },
    { id: 'complement_nb', name: 'Complement Naive Bayes' },
    { id: 'random_forest', name: 'Random Forest' },
    { id: 'regex_baseline', name: 'Regex Baseline' },
  ]
  const recommendedThreshold = model?.recommended_threshold?.threshold

  async function handleSaveEngine() {
    setSavingEngine(true)
    setEngineMsg(null)
    setEngineErr(null)
    try {
      const updated = await saveDetectionSettings({
        default_model_id: defaultModelId,
        default_threshold: defaultThreshold,
      })
      onDetectionSettingsChange?.(updated)
      setEngineMsg('Global default model and threshold saved.')
    } catch (err) {
      setEngineErr((err as Error).message)
    } finally {
      setSavingEngine(false)
    }
  }

  return (
    <section id="model" className="scroll-mt-20 space-y-4">
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#647084]">
              <Sliders className="h-3.5 w-3.5 text-[#3b82f6]" />
              Global Runtime Configuration
            </div>
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
              Default Detection Model &amp; Threshold
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[#8b95a7]">
              Applies automatically to CSV Batch Scan, Access Log Monitor, Log Import, and initializes Query Scan.
            </p>
          </div>
          <span className="font-mono text-[11.5px] text-[#93c5fd]">
            Active: {modelChoices.find((m) => m.id === (detectionSettings?.default_model_id ?? defaultModelId))?.name ?? defaultModelId} - t={(detectionSettings?.default_threshold ?? defaultThreshold).toFixed(2)}
          </span>
        </div>

        <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label htmlFor="global-model-select" className="mb-1.5 block text-[12px] font-medium text-[#cbd5e1]">
              Default model
            </label>
            <select
              id="global-model-select"
              value={defaultModelId}
              onChange={(e) => setDefaultModelId(e.target.value)}
              className="h-10 w-full rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-3 text-[13px] text-[#f1f5f9] outline-none focus:border-[rgba(96,165,250,0.55)]"
            >
              {modelChoices.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[12px]">
              <label htmlFor="global-threshold-slider" className="font-medium text-[#cbd5e1]">
                Decision threshold
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setDefaultThreshold(0.5)}
                  className="rounded border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2 py-0.5 font-mono text-[10.5px] text-[#94a3b8] transition hover:text-[#f1f5f9]"
                >
                  0.50
                </button>
                {typeof recommendedThreshold === 'number' && (
                  <button
                    type="button"
                    onClick={() => setDefaultThreshold(Number(recommendedThreshold.toFixed(2)))}
                    className="rounded border border-[rgba(56,189,248,0.3)] bg-sky-500/10 px-2 py-0.5 font-mono text-[10.5px] text-[#7dd3fc] transition hover:bg-sky-500/20"
                  >
                    Best F1 ({recommendedThreshold.toFixed(2)})
                  </button>
                )}
              </div>
            </div>
            <div className="flex h-10 items-center gap-3 rounded-md border border-[rgba(148,163,184,0.16)] bg-[#0c1017] px-3">
              <input
                id="global-threshold-slider"
                type="range"
                min={0.05}
                max={0.95}
                step={0.01}
                value={defaultThreshold}
                onChange={(e) => setDefaultThreshold(Number(e.target.value))}
                style={{ ['--range-pct' as string]: `${((defaultThreshold - 0.05) / 0.9) * 100}%` }}
                className="range-slider flex-1 cursor-pointer"
              />
              <span className="w-11 text-right font-mono text-[12.5px] font-semibold tabular-nums text-[#f1f5f9]">
                {defaultThreshold.toFixed(2)}
              </span>
            </div>
          </div>

          <div className="md:col-span-3">
            <button
              type="button"
              disabled={savingEngine}
              onClick={() => void handleSaveEngine()}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-md bg-[#3b82f6] px-4 text-[13px] font-semibold text-white transition hover:bg-[#2563eb] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {savingEngine && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save default</span>
            </button>
          </div>
        </div>

        {engineMsg && (
          <div className="mt-3 flex items-center gap-2 text-[12px] text-emerald-300">
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span>{engineMsg}</span>
          </div>
        )}
        {engineErr && (
          <div role="alert" className="mt-3 flex items-center gap-2 text-[12px] text-rose-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{engineErr}</span>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3 lg:mb-1.5">
          <div className="min-w-0">
            <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#647084]">
              Scientific Evaluation - Model Lab
            </div>
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
              Model Performance &amp; Comparison
            </h2>
            <p className="mt-1 text-[12.5px] text-[#8b95a7]">
              {model
                ? `Deployed: ${model.model} - scikit-learn ${model.sklearn_version ?? '1.2'} - ${compactNumber(model.features.n_features)} TF-IDF n-grams - ${model.headline.latency_ms.toFixed(2)} ms/query - ${model.headline.model_size_kb} KB (.joblib)`
                : 'Evaluation metrics'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#93c5fd]">
            <BrainCircuit className="h-4 w-4 text-[#3b82f6]" />
            scikit-learn {model?.sklearn_version ?? ''} - {model?.model ?? 'LogisticRegression'}
          </span>
        </div>

        {!model ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Skeleton className="h-40 w-full lg:col-span-2" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <div className="space-y-5">
            {/* Headline metrics + Confusion Matrix */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-x-3 lg:gap-y-1.5">
              <div className="flex flex-col gap-2.5 lg:col-span-2 lg:row-start-2">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <Metric label="Accuracy" value={`${model.headline.accuracy.toFixed(2)}%`} />
                  <Metric label="Precision" value={`${model.headline.precision.toFixed(2)}%`} />
                  <Metric label="Recall" value={`${model.headline.recall.toFixed(2)}%`} />
                  <Metric label="F1 Score" value={`${model.headline.f1.toFixed(2)}%`} />
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <Metric label="ROC-AUC" value={`${model.headline.roc_auc.toFixed(2)}%`} accent="text-[#38bdf8]" />
                  <Metric label="PR-AUC" value={`${model.headline.pr_auc.toFixed(2)}%`} accent="text-[#38bdf8]" />
                  <Metric label="FPR" value={`${model.headline.fpr.toFixed(2)}%`} accent="text-[#6ee7b7]" />
                  <Metric label="Latency" value={`${model.headline.latency_ms.toFixed(2)} ms`} accent="text-[#cbd5e1]" />
                </div>
              </div>
              <div className="flex flex-col lg:contents">
                <div className="mb-1.5 flex h-4 items-center justify-between gap-2 lg:col-start-3 lg:row-start-1 lg:mb-0">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#647084]">Confusion Matrix</span>
                  <span className="font-mono text-[11px] text-[#647084]">{compactNumber(model.experiment_1.samples)} unseen test</span>
                </div>
                <div className="flex flex-1 flex-col lg:col-start-3 lg:row-start-2">
                  <ConfusionGrid cm={model.experiment_1.confusion_matrix} />
                </div>
              </div>
            </div>

            {/* Dataset hygiene & bias audit */}
            {model.dataset && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] px-3.5 py-2.5 text-[12px] text-[#8b95a7]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#6ee7b7]">
                  <ShieldCheck className="h-3.5 w-3.5" />Leakage-free split verified
                </span>
                <span>Raw: <strong className="font-mono text-[#f1f5f9]">{model.dataset.raw_rows.toLocaleString()}</strong></span>
                <span>Unique: <strong className="font-mono text-[#f1f5f9]">{model.dataset.unique_rows.toLocaleString()}</strong></span>
                <span>Duplicates removed: <strong className="font-mono text-[#cbd5e1]">{model.dataset.duplicates_removed}</strong></span>
                <span>Label conflicts dropped: <strong className="font-mono text-[#cbd5e1]">{model.dataset.label_conflicts_dropped}</strong></span>
                <span>Train/Test overlap: <strong className="font-mono text-[#6ee7b7]">{model.dataset.leakage_overlap}</strong></span>
                {model.dataset.bias_audit && (
                  <span className="w-full border-t border-[rgba(148,163,184,0.1)] pt-1.5 text-[11px] text-[#647084]">
                    Bias audit (benign class):{' '}
                    <strong className="font-mono text-[#94a3b8]">{model.dataset.bias_audit.benign_with_select.toLocaleString()}</strong> contain <code className="font-mono">SELECT</code> -{' '}
                    <strong className="font-mono text-[#94a3b8]">{model.dataset.bias_audit.benign_with_union_select.toLocaleString()}</strong> contain <code className="font-mono">UNION SELECT</code> -{' '}
                    <strong className="font-mono text-[#94a3b8]">{model.dataset.bias_audit.benign_with_wp_prefix.toLocaleString()}</strong> contain <code className="font-mono">wp_</code> (WordPress queries).
                  </span>
                )}
              </div>
            )}

            {/* 5-model comparison table */}
            {comparison.length > 0 && (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8b95a7]">
                    4 ML Models vs. Regex/WAF Baseline (Identical Unseen Test Set)
                  </h3>
                  <span className="text-[11px] text-[#647084]">5-fold stratified CV shown below</span>
                </div>
                <div className="scroll-thin overflow-x-auto rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a]">
                  <table className="w-full min-w-[820px] border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[rgba(148,163,184,0.13)] text-[11px] font-semibold text-[#8b95a7]">
                        <th className="px-3 py-2.5">Model</th>
                        {['Acc', 'Prec', 'Recall', 'F1', 'FPR', 'ROC-AUC', 'PR-AUC', 'FP / FN', 'Latency', 'Size'].map((h) => (
                          <th key={h} className="px-2.5 py-2.5 text-right">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.map((m) => (
                        <tr key={m.id} className={`border-t border-[rgba(148,163,184,0.08)] ${m.is_deployed ? 'bg-[#3b82f6]/[0.07]' : ''}`}>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: MODEL_COLORS[m.id] ?? '#94a3b8' }} />
                              <div>
                                <div className="flex items-center gap-1.5 font-semibold text-[#f1f5f9]">
                                  <span>{m.name}</span>
                                  {m.is_deployed && (
                                    <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#7dd3fc]">
                                      <CheckCircle2 className="h-2.5 w-2.5" />Deployed
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10.5px] text-[#647084]">{m.type}</div>
                              </div>
                            </div>
                          </td>
                          <Td>{m.accuracy.toFixed(2)}%</Td>
                          <Td>{m.precision.toFixed(2)}%</Td>
                          <Td>{m.recall.toFixed(2)}%</Td>
                          <Td strong>{m.f1.toFixed(2)}%</Td>
                          <Td tone={m.fpr < 1 ? 'good' : 'bad'}>{m.fpr.toFixed(2)}%</Td>
                          <Td>{m.roc_auc.toFixed(2)}%</Td>
                          <Td>{m.pr_auc.toFixed(2)}%</Td>
                          <Td><span className="text-amber-300">{m.confusion_matrix.fp}</span><span className="text-[#647084]"> / </span><span className="text-rose-300">{m.confusion_matrix.fn}</span></Td>
                          <Td>{m.latency_ms.toFixed(3)} ms</Td>
                          <Td muted>{m.model_size_kb.toFixed(1)} KB</Td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ROC & PR curves */}
            {rocData.length > 0 && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <CurvePanel title="ROC Curve (TPR vs. FPR)" subtitle="Higher & closer to top-left indicates stronger separation." data={rocData} models={comparison} xLabel="FPR (%)" yLabel="TPR (%)" diagonal />
                <CurvePanel title="Precision-Recall Curve" subtitle="Critical for imbalanced security datasets." data={prData} models={comparison} xLabel="Recall (%)" yLabel="Precision (%)" />
              </div>
            )}

            {/* 5-Fold CV & Ablation */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {model.cross_validation && (
                <Panel title="5-Fold Stratified Cross-Validation (Mean ± Std)" icon={<BrainCircuit className="h-3.5 w-3.5 text-[#38bdf8]" />}>
                  <table className="w-full min-w-[400px] text-left text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[rgba(148,163,184,0.12)] text-[#647084]">
                        <th className="py-1.5 pr-2">Model</th>
                        <th className="px-2 py-1.5 text-right">F1</th>
                        <th className="px-2 py-1.5 text-right">Recall</th>
                        <th className="pl-2 py-1.5 text-right">ROC-AUC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(model.cross_validation).map(([name, cv]) => (
                        <tr key={name} className="border-t border-[rgba(148,163,184,0.08)]">
                          <td className="py-2 pr-2 font-medium text-[#e2e8f0]">{name}</td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">{cv.f1.mean.toFixed(2)} ± {cv.f1.std.toFixed(2)}%</td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">{cv.recall.mean.toFixed(2)} ± {cv.recall.std.toFixed(2)}%</td>
                          <td className="pl-2 py-2 text-right font-mono tabular-nums text-[#7dd3fc]">{cv.roc_auc.mean.toFixed(2)} ± {cv.roc_auc.std.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>
              )}

              {model.ablation && (
                <Panel title="Ablation: Raw vs. Normalized" icon={<FlaskConical className="h-3.5 w-3.5 text-[#10b981]" />} right={`${model.ablation.obfuscation_samples} evasion cases`}>
                  <table className="w-full text-left text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[rgba(148,163,184,0.12)] text-[#647084]">
                        <th className="py-1.5 pr-2">Input</th>
                        <th className="px-2 py-1.5 text-right">Held-Out F1</th>
                        <th className="px-2 py-1.5 text-right">Evasion Acc</th>
                        <th className="px-2 py-1.5 text-right">Evasion Rec</th>
                        <th className="pl-2 py-1.5 text-right">FPR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(['raw', 'normalized'] as const).map((k) => {
                        const v = model.ablation![k]
                        return (
                          <tr key={k} className="border-t border-[rgba(148,163,184,0.08)]">
                            <td className="py-2 pr-2 font-medium text-[#e2e8f0]">{k === 'raw' ? 'Raw input' : 'Normalized (URL/comment/hex)'}</td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">{v.held_out.f1.toFixed(2)}%</td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">{v.obfuscation.accuracy.toFixed(1)}%</td>
                            <td className={`px-2 py-2 text-right font-mono font-semibold tabular-nums ${k === 'normalized' ? 'text-[#6ee7b7]' : 'text-[#cbd5e1]'}`}>{v.obfuscation.recall.toFixed(1)}%</td>
                            <td className="pl-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">{v.obfuscation.fpr.toFixed(1)}%</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {Object.entries(model.ablation.normalized.obfuscation.by_category).map(([cat, s]) => (
                      <span key={cat} className="rounded border border-[rgba(148,163,184,0.14)] bg-[#0c1017] px-2 py-0.5 font-mono text-[10px] text-[#94a3b8]">
                        {CATEGORY_LABELS[cat] ?? cat}: {s.correct}/{s.total}
                      </span>
                    ))}
                  </div>
                </Panel>
              )}
            </div>

            {/* Threshold Tuning */}
            {model.threshold_tuning && model.threshold_tuning.length > 0 && (
              <div className="grid grid-cols-1 gap-5 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-4 lg:grid-cols-2">
                <div className="flex flex-col">
                  <div className="mb-1 text-[12px] font-semibold text-[#f1f5f9]">Threshold Tuning (Recall vs. FPR Trade-Off)</div>
                  <p className="mb-3 text-[11.5px] text-[#8b95a7]">
                    Zoomed dual axis — best F1 operating point with FPR &lt; 1%:{' '}
                    <strong className="font-mono text-[#6ee7b7]">t = {model.recommended_threshold?.threshold.toFixed(2) ?? '0.50'}</strong>{' '}
                    (Recall {model.recommended_threshold?.recall.toFixed(2)}%, FPR {model.recommended_threshold?.fpr.toFixed(2)}%)
                  </p>
                  <div className="h-56 w-full flex-1">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={model.threshold_tuning} margin={{ top: 8, right: 6, left: 0, bottom: 18 }}>
                        <CartesianGrid stroke="rgba(148,163,184,0.1)" strokeDasharray="3 3" />
                        <XAxis dataKey="threshold" stroke="#647084" tick={{ fontSize: 10 }} label={{ value: 'Decision Threshold', position: 'insideBottom', offset: -12, fill: '#647084', fontSize: 10 }} />
                        <YAxis yAxisId="left" domain={[97.5, 100]} ticks={[97.5, 98, 98.5, 99, 99.5, 100]} stroke="#38bdf8" tick={{ fontSize: 10 }} tickFormatter={(v) => `${Number(v).toFixed(1)}%`} width={46} />
                        <YAxis yAxisId="right" orientation="right" domain={[0, 0.5]} ticks={[0, 0.1, 0.2, 0.3, 0.4, 0.5]} stroke="#f43f5e" tick={{ fontSize: 10 }} tickFormatter={(v) => `${Number(v).toFixed(2)}%`} width={44} />
                        <Tooltip contentStyle={TOOLTIP_STYLE} />
                        <Line yAxisId="left" type="monotone" dataKey="recall" name="Recall (%)" stroke="#38bdf8" strokeWidth={2} dot={{ r: 2.5 }} />
                        <Line yAxisId="left" type="monotone" dataKey="f1" name="F1 (%)" stroke="#10b981" strokeWidth={2} dot={false} />
                        <Line yAxisId="right" type="monotone" dataKey="fpr" name="FPR (%)" stroke="#f43f5e" strokeWidth={2} dot={{ r: 2.5 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-[#8b95a7]">
                    <LegendDot color="#38bdf8" label="Recall (left)" />
                    <LegendDot color="#10b981" label="F1 (left)" />
                    <LegendDot color="#f43f5e" label="FPR (right)" />
                  </div>
                </div>

                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[380px] text-left text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[rgba(148,163,184,0.14)] text-[#647084]">
                        <th className="py-1.5 pr-2">Thresh</th>
                        {['Prec', 'Recall', 'F1', 'FPR', 'FP / FN'].map((h) => <th key={h} className="px-2 py-1.5 text-right">{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {model.threshold_tuning.map((r) => {
                        const rec = model.recommended_threshold?.threshold === r.threshold
                        return (
                          <tr key={r.threshold} className={`border-t border-[rgba(148,163,184,0.08)] ${rec ? 'bg-emerald-500/[0.08]' : ''}`}>
                            <td className="py-1.5 pr-2 font-mono font-semibold text-[#f1f5f9]">
                              {r.threshold.toFixed(2)}{rec && <span className="ml-1 text-[9.5px] text-[#6ee7b7]">★</span>}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#cbd5e1]">{r.precision.toFixed(2)}%</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#cbd5e1]">{r.recall.toFixed(2)}%</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#cbd5e1]">{r.f1.toFixed(2)}%</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#6ee7b7]">{r.fpr.toFixed(2)}%</td>
                            <td className="pl-2 py-1.5 text-right font-mono tabular-nums text-[#94a3b8]">{r.fp} / {r.fn}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* OOD stress benchmark & exported PNG figures */}
            {(model.ood_benchmark || (model.figures?.length ?? 0) > 0) && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {model.ood_benchmark && (
                  <Panel title="Curated OOD Stress Benchmark" icon={<Globe className="h-3.5 w-3.5 text-[#a78bfa]" />} right={`${model.ood_benchmark.samples} unseen cases`} subtitle={model.ood_benchmark.note}>
                    <table className="w-full min-w-[360px] text-left text-[11.5px]">
                      <thead>
                        <tr className="border-b border-[rgba(148,163,184,0.12)] text-[#647084]">
                          <th className="py-1.5 pr-2">Model</th>
                          {['Acc', 'F1', 'FPR', 'FP / FN'].map((h) => <th key={h} className="px-2 py-1.5 text-right">{h}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {model.ood_benchmark.models.map((r) => (
                          <tr key={r.id} className="border-t border-[rgba(148,163,184,0.08)]">
                            <td className="py-1.5 pr-2 font-medium text-[#e2e8f0]">{r.name}</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#cbd5e1]">{r.accuracy.toFixed(1)}%</td>
                            <td className="px-2 py-1.5 text-right font-mono font-semibold tabular-nums text-[#f1f5f9]">{r.f1.toFixed(1)}%</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#6ee7b7]">{r.fpr.toFixed(1)}%</td>
                            <td className="pl-2 py-1.5 text-right font-mono tabular-nums text-[#94a3b8]">{r.confusion_matrix.fp} / {r.confusion_matrix.fn}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Panel>
                )}

                {model.figures && model.figures.length > 0 && (
                  <Panel title="Thesis Figures (200 DPI PNG)" icon={<Download className="h-3.5 w-3.5 text-[#38bdf8]" />} subtitle="Matplotlib plots ready for direct insertion into Word or LaTeX.">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {model.figures.map((figPath) => {
                        const file = figPath.split('/').pop() ?? figPath
                        return (
                          <a
                            key={file}
                            href={`/api/figures/${file}`}
                            download={file}
                            className="flex items-center justify-between gap-2 rounded-md border border-[rgba(148,163,184,0.15)] bg-[#0c1017] px-3 py-2 text-[11.5px] font-medium text-[#cbd5e1] transition hover:border-[rgba(56,189,248,0.4)] hover:text-[#f1f5f9]"
                          >
                            <span className="truncate">{FIGURE_LABELS[file] ?? file}</span>
                            <Download className="h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
                          </a>
                        )
                      })}
                    </div>
                  </Panel>
                )}
              </div>
            )}

            <div className="flex items-start gap-2 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] px-3.5 py-2.5 text-[11.5px] text-[#8b95a7]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
              <span>
                <strong className="text-[#cbd5e1]">Transparency Note:</strong>{' '}
                {model.attack_type_note ?? 'Attack type labels are assigned via post-detection rule tagging (Regex), NOT multi-class ML.'}{' '}
                Reproducible via <code className="font-mono text-[#e2e8f0]">python3 ml/train_model.py</code> (<code className="font-mono text-[#e2e8f0]">ml/artifacts/thesis_tables.md</code>).
              </span>
            </div>
          </div>
        )}
      </Card>
    </section>
  )
}

function Panel({ title, icon, right, subtitle, children }: { title: string; icon: React.ReactNode; right?: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-4">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#f1f5f9]">{icon}<span>{title}</span></div>
        {right && <span className="font-mono text-[10.5px] text-[#647084]">{right}</span>}
      </div>
      {subtitle && <p className="mb-2.5 text-[11px] text-[#647084]">{subtitle}</p>}
      <div className="scroll-thin overflow-x-auto">{children}</div>
    </div>
  )
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />{label}
    </span>
  )
}

function Metric({ label, value, accent = 'text-[#f1f5f9]' }: { label: string; value: string; accent?: string }) {
  return (
    <div className="flex flex-col justify-center rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] px-3 py-2.5">
      <div className="text-[11px] font-medium text-[#8b95a7]">{label}</div>
      <div className={`mt-0.5 font-mono text-[18px] font-bold leading-tight tabular-nums ${accent}`}>{value}</div>
    </div>
  )
}

function Td({ children, strong, muted, tone }: { children: React.ReactNode; strong?: boolean; muted?: boolean; tone?: 'good' | 'bad' }) {
  const cls = tone === 'good' ? 'text-[#6ee7b7]' : tone === 'bad' ? 'text-[#fda4af]' : strong ? 'font-semibold text-[#f1f5f9]' : muted ? 'text-[#8b95a7]' : 'text-[#cbd5e1]'
  return <td className={`px-2.5 py-2.5 text-right font-mono tabular-nums ${cls}`}>{children}</td>
}

function CurvePanel({ title, subtitle, data, models, xLabel, yLabel, diagonal }: {
  title: string; subtitle: string; data: Record<string, number>[]; models: ModelComparisonRow[]; xLabel: string; yLabel: string; diagonal?: boolean
}) {
  return (
    <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-4">
      <div className="text-[12px] font-semibold text-[#f1f5f9]">{title}</div>
      <div className="mb-3 text-[11px] text-[#647084]">{subtitle}</div>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 14, left: 6, bottom: 20 }}>
            <CartesianGrid stroke="rgba(148,163,184,0.1)" strokeDasharray="3 3" />
            <XAxis dataKey="x" type="number" domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} stroke="#647084" tick={{ fontSize: 10 }} label={{ value: xLabel, position: 'insideBottom', offset: -12, fill: '#647084', fontSize: 10 }} />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} stroke="#647084" tick={{ fontSize: 10 }} width={40} label={{ value: yLabel, angle: -90, position: 'insideLeft', offset: 2, fill: '#647084', fontSize: 10, style: { textAnchor: 'middle' } }} />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            {diagonal && <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 100, y: 100 }]} stroke="#475569" strokeDasharray="4 4" />}
            {models.map((m) => (
              <Line key={m.id} type="monotone" dataKey={m.id} name={m.name} stroke={MODEL_COLORS[m.id] ?? '#94a3b8'} strokeWidth={m.is_deployed ? 2.5 : 1.6} dot={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[#8b95a7]">
        {models.map((m) => <LegendDot key={m.id} color={MODEL_COLORS[m.id] ?? '#94a3b8'} label={m.name} />)}
      </div>
    </div>
  )
}

function ConfusionGrid({ cm }: { cm: ConfusionMatrix }) {
  const cells = [
    { label: 'True Positive', value: cm.tp, sub: 'Attack → Attack', good: true },
    { label: 'True Negative', value: cm.tn, sub: 'Normal → Normal', good: true },
    { label: 'False Positive', value: cm.fp, sub: 'Normal → Attack', good: false },
    { label: 'False Negative', value: cm.fn, sub: 'Attack → Normal', good: false },
  ]
  return (
    <div className="grid flex-1 grid-cols-2 gap-2.5">
      {cells.map((c) => (
        <div key={c.label} className={`flex flex-col justify-center rounded-md border px-3 py-2.5 ${c.good ? 'border-[rgba(16,185,129,0.22)] bg-emerald-500/[0.06]' : 'border-[rgba(244,63,94,0.22)] bg-rose-500/[0.06]'}`}>
          <div className={`font-mono text-lg font-bold leading-tight tabular-nums ${c.good ? 'text-[#6ee7b7]' : 'text-[#fda4af]'}`}>{compactNumber(c.value)}</div>
          <div className="mt-0.5 text-[11px] font-semibold text-[#cbd5e1]">{c.label}</div>
          <div className="text-[10px] text-[#647084]">{c.sub}</div>
        </div>
      ))}
    </div>
  )
}
