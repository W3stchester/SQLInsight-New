import { useMemo } from 'react'
import {
  BrainCircuit,
  CheckCircle2,
  FlaskConical,
  Info,
  ShieldCheck,
} from 'lucide-react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { ConfusionMatrix, CurvePoint, ModelComparisonRow, ModelResponse } from '../types'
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

function mergeCurves(
  models: ModelComparisonRow[],
  curveKey: 'roc_curve' | 'pr_curve',
): Record<string, number>[] {
  // Sample uniform x-grid [0, 0.02, ..., 1.0] via linear interpolation for clean multi-line charts.
  const xs = Array.from({ length: 26 }, (_, i) => Number((i / 25).toFixed(2)))
  const interp = (pts: CurvePoint[], targetX: number): number => {
    if (pts.length === 0) return 0
    if (targetX <= pts[0].x) return Number((pts[0].y * 100).toFixed(2))
    if (targetX >= pts[pts.length - 1].x) return Number((pts[pts.length - 1].y * 100).toFixed(2))
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1]
      const curr = pts[i]
      if (targetX <= curr.x) {
        const span = curr.x - prev.x
        const t = span > 0 ? (targetX - prev.x) / span : 0
        return Number(((prev.y + t * (curr.y - prev.y)) * 100).toFixed(2))
      }
    }
    return Number((pts[pts.length - 1].y * 100).toFixed(2))
  }

  return xs.map((x) => {
    const row: Record<string, number> = { x: Math.round(x * 100) }
    for (const m of models) {
      row[m.id] = interp(m[curveKey], x)
    }
    return row
  })
}

export default function ModelPerformance({
  model,
}: {
  model: ModelResponse | null
}) {
  const comparison = model?.comparison ?? []
  const rocData = useMemo(
    () => (comparison.length ? mergeCurves(comparison, 'roc_curve') : []),
    [comparison],
  )
  const prData = useMemo(
    () => (comparison.length ? mergeCurves(comparison, 'pr_curve') : []),
    [comparison],
  )

  return (
    <section id="model" className="scroll-mt-20 space-y-4">
      <Card className="p-5">
        {/* Header */}
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3 lg:mb-1.5">
          <div className="min-w-0">
            <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#647084]">
              Scientific Evaluation · Model Lab
            </div>
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
              Model Performance &amp; Comparison
            </h2>
            <p className="mt-1 text-[12.5px] leading-[1.45] text-[#8b95a7]">
              {model
                ? `Deployed: ${model.model} · ${compactNumber(model.features.n_features)} normalized n-grams · ${model.headline.latency_ms.toFixed(3)} ms/query · ${model.headline.model_size_kb} KB`
                : 'Evaluation metrics'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#93c5fd]">
            <BrainCircuit className="h-4 w-4 text-[#3b82f6]" />
            {model?.model ?? 'LogisticRegression'}
          </span>
        </div>

        {!model ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Skeleton className="h-40 w-full lg:col-span-2" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <div className="space-y-5">
            {/* Top aligned KPI + Confusion Matrix grid */}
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
                  <Metric label="Latency" value={`${model.headline.latency_ms.toFixed(3)} ms`} accent="text-[#cbd5e1]" />
                </div>
              </div>

              <div className="flex flex-col lg:contents">
                <div className="mb-1.5 flex h-4 items-center justify-between gap-2 lg:col-start-3 lg:row-start-1 lg:mb-0">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#647084]">
                    Confusion Matrix
                  </span>
                  <span className="font-mono text-[11px] text-[#647084]">
                    {compactNumber(model.experiment_1.samples)} unseen test
                  </span>
                </div>
                <div className="flex flex-1 flex-col lg:col-start-3 lg:row-start-2">
                  <ConfusionGrid cm={model.experiment_1.confusion_matrix} />
                </div>
              </div>
            </div>

            {/* Dataset hygiene & Leakage control strip */}
            {model.dataset && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] px-3.5 py-2.5 text-[12px] text-[#8b95a7]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#6ee7b7]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Leakage-free split verified
                </span>
                <span>
                  Raw: <strong className="font-mono text-[#f1f5f9]">{model.dataset.raw_rows.toLocaleString()}</strong>
                </span>
                <span>
                  Unique: <strong className="font-mono text-[#f1f5f9]">{model.dataset.unique_rows.toLocaleString()}</strong>
                </span>
                <span>
                  Duplicates removed: <strong className="font-mono text-[#cbd5e1]">{model.dataset.duplicates_removed}</strong>
                </span>
                <span>
                  Label conflicts dropped: <strong className="font-mono text-[#cbd5e1]">{model.dataset.label_conflicts_dropped}</strong>
                </span>
                <span>
                  Train/Test overlap: <strong className="font-mono text-[#6ee7b7]">{model.dataset.leakage_overlap}</strong>
                </span>
              </div>
            )}

            {/* 5-Method Comparison Table (4 ML + Regex Baseline) */}
            {comparison.length > 0 && (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8b95a7]">
                    4 ML Models vs. Regex/WAF Baseline (Identical Unseen Test Set)
                  </h3>
                  <span className="text-[11px] text-[#647084]">
                    5-fold stratified CV shown below
                  </span>
                </div>
                <div className="scroll-thin overflow-x-auto rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a]">
                  <table className="w-full min-w-[820px] border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[rgba(148,163,184,0.13)] text-[11px] font-semibold text-[#8b95a7]">
                        <th className="px-3 py-2.5">Model</th>
                        <th className="px-2.5 py-2.5 text-right">Acc</th>
                        <th className="px-2.5 py-2.5 text-right">Prec</th>
                        <th className="px-2.5 py-2.5 text-right">Recall</th>
                        <th className="px-2.5 py-2.5 text-right">F1</th>
                        <th className="px-2.5 py-2.5 text-right">FPR</th>
                        <th className="px-2.5 py-2.5 text-right">ROC-AUC</th>
                        <th className="px-2.5 py-2.5 text-right">PR-AUC</th>
                        <th className="px-2.5 py-2.5 text-right">FP / FN</th>
                        <th className="px-2.5 py-2.5 text-right">Latency</th>
                        <th className="px-3 py-2.5 text-right">Size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.map((m) => (
                        <tr
                          key={m.id}
                          className={`border-t border-[rgba(148,163,184,0.08)] ${
                            m.is_deployed ? 'bg-[#3b82f6]/[0.07]' : ''
                          }`}
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: MODEL_COLORS[m.id] ?? '#94a3b8' }}
                              />
                              <div>
                                <div className="flex items-center gap-1.5 font-semibold text-[#f1f5f9]">
                                  <span>{m.name}</span>
                                  {m.is_deployed && (
                                    <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#7dd3fc]">
                                      <CheckCircle2 className="h-2.5 w-2.5" />
                                      Deployed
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
                          <Td>
                            <span className="text-amber-300">{m.confusion_matrix.fp}</span>
                            <span className="text-[#647084]"> / </span>
                            <span className="text-rose-300">{m.confusion_matrix.fn}</span>
                          </Td>
                          <Td>{m.latency_ms.toFixed(3)} ms</Td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#8b95a7]">
                            {m.model_size_kb.toFixed(1)} KB
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ROC Curve & Precision-Recall Curve */}
            {rocData.length > 0 && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <CurvePanel
                  title="ROC Curve (TPR vs. FPR)"
                  subtitle="Higher & closer to top-left indicates stronger separation."
                  data={rocData}
                  models={comparison}
                  xLabel="FPR (%)"
                  yLabel="TPR (%)"
                  diagonal
                />
                <CurvePanel
                  title="Precision-Recall Curve"
                  subtitle="Critical for imbalanced security datasets."
                  data={prData}
                  models={comparison}
                  xLabel="Recall (%)"
                  yLabel="Precision (%)"
                />
              </div>
            )}

            {/* 5-Fold CV & Normalization Ablation Study */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {model.cross_validation && (
                <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-4">
                  <div className="mb-2.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#f1f5f9]">
                    <BrainCircuit className="h-3.5 w-3.5 text-[#38bdf8]" />
                    <span>5-Fold Stratified Cross-Validation (Mean ± Std)</span>
                  </div>
                  <div className="scroll-thin overflow-x-auto">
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
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">
                              {cv.f1.mean.toFixed(2)} ± {cv.f1.std.toFixed(2)}%
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">
                              {cv.recall.mean.toFixed(2)} ± {cv.recall.std.toFixed(2)}%
                            </td>
                            <td className="pl-2 py-2 text-right font-mono tabular-nums text-[#7dd3fc]">
                              {cv.roc_auc.mean.toFixed(2)} ± {cv.roc_auc.std.toFixed(2)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {model.ablation && (
                <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-4">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#f1f5f9]">
                      <FlaskConical className="h-3.5 w-3.5 text-[#10b981]" />
                      <span>Ablation: Raw vs. Normalized</span>
                    </div>
                    <span className="font-mono text-[10.5px] text-[#647084]">
                      {model.ablation.obfuscation_samples} evasion cases
                    </span>
                  </div>
                  <div className="scroll-thin overflow-x-auto">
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
                              <td className="py-2 pr-2 font-medium text-[#e2e8f0]">
                                {k === 'raw' ? 'Raw input' : 'Normalized (URL/comment/hex)'}
                              </td>
                              <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">
                                {v.held_out.f1.toFixed(2)}%
                              </td>
                              <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">
                                {v.obfuscation.accuracy.toFixed(1)}%
                              </td>
                              <td
                                className={`px-2 py-2 text-right font-mono font-semibold tabular-nums ${
                                  k === 'normalized' ? 'text-[#6ee7b7]' : 'text-[#cbd5e1]'
                                }`}
                              >
                                {v.obfuscation.recall.toFixed(1)}%
                              </td>
                              <td className="pl-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">
                                {v.obfuscation.fpr.toFixed(1)}%
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {Object.entries(model.ablation.normalized.obfuscation.by_category).map(([cat, s]) => (
                      <span
                        key={cat}
                        className="rounded border border-[rgba(148,163,184,0.14)] bg-[#0c1017] px-2 py-0.5 font-mono text-[10px] text-[#94a3b8]"
                      >
                        {CATEGORY_LABELS[cat] ?? cat}: {s.correct}/{s.total}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Threshold Tuning Chart & Table */}
            {model.threshold_tuning && model.threshold_tuning.length > 0 && (
              <div className="grid grid-cols-1 gap-5 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-4 lg:grid-cols-2">
                <div className="flex flex-col">
                  <div className="mb-1 text-[12px] font-semibold text-[#f1f5f9]">
                    Threshold Tuning (Recall vs. FPR Trade-Off)
                  </div>
                  <p className="mb-3 text-[11.5px] text-[#8b95a7]">
                    Zoomed dual axis — highest Recall with FPR &lt; 1%:{' '}
                    <strong className="font-mono text-[#6ee7b7]">
                      t = {model.recommended_threshold?.threshold.toFixed(2) ?? '0.50'}
                    </strong>{' '}
                    (Recall {model.recommended_threshold?.recall.toFixed(2)}%, FPR{' '}
                    {model.recommended_threshold?.fpr.toFixed(2)}%)
                  </p>
                  <div className="h-56 w-full flex-1">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={model.threshold_tuning}
                        margin={{ top: 8, right: 6, left: 0, bottom: 18 }}
                      >
                        <CartesianGrid stroke="rgba(148,163,184,0.1)" strokeDasharray="3 3" />
                        <XAxis
                          dataKey="threshold"
                          stroke="#647084"
                          tick={{ fontSize: 10 }}
                          label={{ value: 'Decision Threshold', position: 'insideBottom', offset: -12, fill: '#647084', fontSize: 10 }}
                        />
                        <YAxis
                          yAxisId="left"
                          domain={[98.5, 100]}
                          ticks={[98.5, 99.0, 99.5, 100.0]}
                          stroke="#38bdf8"
                          tick={{ fontSize: 10 }}
                          tickFormatter={(v) => `${Number(v).toFixed(1)}%`}
                          width={46}
                        />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          domain={[0, 0.4]}
                          ticks={[0, 0.1, 0.2, 0.3, 0.4]}
                          stroke="#f43f5e"
                          tick={{ fontSize: 10 }}
                          tickFormatter={(v) => `${Number(v).toFixed(2)}%`}
                          width={44}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#0c1017',
                            border: '1px solid rgba(148,163,184,0.25)',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                          }}
                        />
                        <Line yAxisId="left" type="monotone" dataKey="recall" name="Recall (%)" stroke="#38bdf8" strokeWidth={2} dot={{ r: 2.5 }} />
                        <Line yAxisId="left" type="monotone" dataKey="f1" name="F1 (%)" stroke="#10b981" strokeWidth={2} dot={false} />
                        <Line yAxisId="right" type="monotone" dataKey="fpr" name="FPR (%)" stroke="#f43f5e" strokeWidth={2} dot={{ r: 2.5 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-[#8b95a7]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#38bdf8]" />Recall (left)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#10b981]" />F1 (left)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full bg-[#f43f5e]" />FPR (right)
                    </span>
                  </div>
                </div>

                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[380px] text-left text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[rgba(148,163,184,0.14)] text-[#647084]">
                        <th className="py-1.5 pr-2">Thresh</th>
                        <th className="px-2 py-1.5 text-right">Prec</th>
                        <th className="px-2 py-1.5 text-right">Recall</th>
                        <th className="px-2 py-1.5 text-right">F1</th>
                        <th className="px-2 py-1.5 text-right">FPR</th>
                        <th className="pl-2 py-1.5 text-right">FP / FN</th>
                      </tr>
                    </thead>
                    <tbody>
                      {model.threshold_tuning.map((r) => {
                        const rec = model.recommended_threshold?.threshold === r.threshold
                        return (
                          <tr
                            key={r.threshold}
                            className={`border-t border-[rgba(148,163,184,0.08)] ${
                              rec ? 'bg-emerald-500/[0.08]' : ''
                            }`}
                          >
                            <td className="py-1.5 pr-2 font-mono font-semibold text-[#f1f5f9]">
                              {r.threshold.toFixed(2)}
                              {rec && <span className="ml-1 text-[9.5px] text-[#6ee7b7]">★</span>}
                            </td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#cbd5e1]">{r.precision.toFixed(2)}%</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#cbd5e1]">{r.recall.toFixed(2)}%</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#cbd5e1]">{r.f1.toFixed(2)}%</td>
                            <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#6ee7b7]">{r.fpr.toFixed(2)}%</td>
                            <td className="pl-2 py-1.5 text-right font-mono tabular-nums text-[#94a3b8]">
                              {r.fp} / {r.fn}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Scientific transparency note */}
            <div className="flex items-start gap-2 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] px-3.5 py-2.5 text-[11.5px] text-[#8b95a7]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
              <span>
                <strong className="text-[#cbd5e1]">Transparency Note:</strong>{' '}
                {model.attack_type_note ?? 'Attack type labels are assigned via post-detection rule tagging (Regex), NOT multi-class ML.'}{' '}
                All metrics above are reproducible via <code className="font-mono text-[#e2e8f0]">python3 ml/train_model.py</code> (tables exported to <code className="font-mono text-[#e2e8f0]">ml/artifacts/thesis_tables.md</code>).
              </span>
            </div>
          </div>
        )}
      </Card>
    </section>
  )
}

function Metric({
  label,
  value,
  accent = 'text-[#f1f5f9]',
}: {
  label: string
  value: string
  accent?: string
}) {
  return (
    <div className="flex flex-col justify-center rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] px-3 py-2.5">
      <div className="text-[11px] font-medium text-[#8b95a7]">{label}</div>
      <div className={`mt-0.5 font-mono text-[18px] font-bold leading-tight tabular-nums ${accent}`}>
        {value}
      </div>
    </div>
  )
}

function Td({
  children,
  strong,
  tone,
}: {
  children: React.ReactNode
  strong?: boolean
  tone?: 'good' | 'bad'
}) {
  const cls =
    tone === 'good'
      ? 'text-[#6ee7b7]'
      : tone === 'bad'
        ? 'text-[#fda4af]'
        : strong
          ? 'font-semibold text-[#f1f5f9]'
          : 'text-[#cbd5e1]'
  return (
    <td className={`px-2.5 py-2.5 text-right font-mono tabular-nums ${cls}`}>
      {children}
    </td>
  )
}

function CurvePanel({
  title,
  subtitle,
  data,
  models,
  xLabel,
  yLabel,
  diagonal,
}: {
  title: string
  subtitle: string
  data: Record<string, number>[]
  models: ModelComparisonRow[]
  xLabel: string
  yLabel: string
  diagonal?: boolean
}) {
  return (
    <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-4">
      <div className="text-[12px] font-semibold text-[#f1f5f9]">{title}</div>
      <div className="mb-3 text-[11px] text-[#647084]">{subtitle}</div>
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 14, left: 6, bottom: 20 }}>
            <CartesianGrid stroke="rgba(148,163,184,0.1)" strokeDasharray="3 3" />
            <XAxis
              dataKey="x"
              type="number"
              domain={[0, 100]}
              ticks={[0, 20, 40, 60, 80, 100]}
              stroke="#647084"
              tick={{ fontSize: 10 }}
              label={{ value: xLabel, position: 'insideBottom', offset: -12, fill: '#647084', fontSize: 10 }}
            />
            <YAxis
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              stroke="#647084"
              tick={{ fontSize: 10 }}
              width={40}
              label={{ value: yLabel, angle: -90, position: 'insideLeft', offset: 2, fill: '#647084', fontSize: 10, style: { textAnchor: 'middle' } }}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#0c1017',
                border: '1px solid rgba(148,163,184,0.25)',
                borderRadius: '6px',
                fontSize: '11px',
              }}
            />
            {diagonal && (
              <ReferenceLine
                segment={[{ x: 0, y: 0 }, { x: 100, y: 100 }]}
                stroke="#475569"
                strokeDasharray="4 4"
              />
            )}
            {models.map((m) => (
              <Line
                key={m.id}
                type="monotone"
                dataKey={m.id}
                name={m.name}
                stroke={MODEL_COLORS[m.id] ?? '#94a3b8'}
                strokeWidth={m.is_deployed ? 2.5 : 1.6}
                dot={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[#8b95a7]">
        {models.map((m) => (
          <span key={m.id} className="inline-flex items-center gap-1">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: MODEL_COLORS[m.id] ?? '#94a3b8' }}
            />
            {m.name}
          </span>
        ))}
      </div>
    </div>
  )
}

function ConfusionGrid({ cm }: { cm: ConfusionMatrix }) {
  const cells = [
    {
      label: 'True Positive',
      value: cm.tp,
      sub: 'Attack → Attack',
      tone: 'good',
    },
    {
      label: 'True Negative',
      value: cm.tn,
      sub: 'Normal → Normal',
      tone: 'good',
    },
    {
      label: 'False Positive',
      value: cm.fp,
      sub: 'Normal → Attack',
      tone: 'bad',
    },
    {
      label: 'False Negative',
      value: cm.fn,
      sub: 'Attack → Normal',
      tone: 'bad',
    },
  ]
  return (
    <div className="grid flex-1 grid-cols-2 gap-2.5">
      {cells.map((c) => (
        <div
          key={c.label}
          className={`flex flex-col justify-center rounded-md border px-3 py-2.5 ${
            c.tone === 'good'
              ? 'border-[rgba(16,185,129,0.22)] bg-emerald-500/[0.06]'
              : 'border-[rgba(244,63,94,0.22)] bg-rose-500/[0.06]'
          }`}
        >
          <div
            className={`font-mono text-lg font-bold leading-tight tabular-nums ${
              c.tone === 'good' ? 'text-[#6ee7b7]' : 'text-[#fda4af]'
            }`}
          >
            {compactNumber(c.value)}
          </div>
          <div className="mt-0.5 text-[11px] font-semibold text-[#cbd5e1]">
            {c.label}
          </div>
          <div className="text-[10px] text-[#647084]">{c.sub}</div>
        </div>
      ))}
    </div>
  )
}
