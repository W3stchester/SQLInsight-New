import { CheckCircle2 } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ModelComparisonRow, ModelResponse } from '../../types'
import { LegendDot, MODEL_COLORS, Td, TOOLTIP_STYLE } from './shared'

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

export function ComparisonTable({ comparison }: { comparison: ModelComparisonRow[] }) {
  return (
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
  )
}

export function RocPrCurves({ rocData, prData, comparison }: {
  rocData: Record<string, number>[]
  prData: Record<string, number>[]
  comparison: ModelComparisonRow[]
}) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <CurvePanel title="ROC Curve (TPR vs. FPR)" subtitle="Higher & closer to top-left indicates stronger separation." data={rocData} models={comparison} xLabel="FPR (%)" yLabel="TPR (%)" diagonal />
      <CurvePanel title="Precision-Recall Curve" subtitle="Critical for imbalanced security datasets." data={prData} models={comparison} xLabel="Recall (%)" yLabel="Precision (%)" />
    </div>
  )
}

export function ThresholdTuningPanel({ model }: { model: ModelResponse }) {
  if (!model.threshold_tuning || model.threshold_tuning.length === 0) return null
  return (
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
  )
}
