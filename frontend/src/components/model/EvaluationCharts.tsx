import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { ModelComparisonRow, ModelResponse } from '../../types'
import { LegendDot, MODEL_COLORS, Td, TOOLTIP_STYLE } from './shared'

function CurvePanel({ title, subtitle, data, models, activeModelId, xLabel, yLabel, diagonal }: {
  title: string
  subtitle: string
  data: Record<string, number>[]
  models: ModelComparisonRow[]
  activeModelId?: string
  xLabel: string
  yLabel: string
  diagonal?: boolean
}) {
  return (
    <div className="panel p-5">
      <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#f1f5f9]">{title}</h3>
      <p className="mt-0.5 mb-4 text-[12px] text-[#8b95a7]">{subtitle}</p>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 14, left: 6, bottom: 20 }}>
            <CartesianGrid stroke="rgba(148,163,184,0.1)" strokeDasharray="3 3" />
            <XAxis dataKey="x" type="number" domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} stroke="#647084" tick={{ fontSize: 10 }} label={{ value: xLabel, position: 'insideBottom', offset: -12, fill: '#647084', fontSize: 10 }} />
            <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} stroke="#647084" tick={{ fontSize: 10 }} width={40} label={{ value: yLabel, angle: -90, position: 'insideLeft', offset: 2, fill: '#647084', fontSize: 10, style: { textAnchor: 'middle' } }} />
            <Tooltip contentStyle={TOOLTIP_STYLE} />
            {diagonal && <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 100, y: 100 }]} stroke="#475569" strokeDasharray="4 4" />}
            {models.map((m) => (
              <Line
                key={m.id}
                type="monotone"
                dataKey={m.id}
                name={m.name}
                stroke={MODEL_COLORS[m.id] ?? '#94a3b8'}
                strokeWidth={m.id === activeModelId ? 2.6 : 1.5}
                strokeOpacity={activeModelId && m.id !== activeModelId ? 0.65 : 1}
                dot={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#8b95a7]">
        {models.map((m) => <LegendDot key={m.id} color={MODEL_COLORS[m.id] ?? '#94a3b8'} label={m.name} />)}
      </div>
    </div>
  )
}

export function ComparisonTable({
  comparison,
  activeModelId,
  savedModelId,
  onSelectModel,
}: {
  comparison: ModelComparisonRow[]
  activeModelId: string
  savedModelId: string
  onSelectModel?: (id: string) => void
}) {
  return (
    <div className="panel overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[rgba(148,163,184,0.1)] px-5 py-4">
        <div>
          <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[#f1f5f9]">
            Model Comparison (t=0.50)
          </h3>
          <p className="mt-0.5 text-[12px] text-[#8b95a7]">
            4 ML models vs. Regex baseline on the same unseen held-out test set. Click a row to inspect it above and in Curves &amp; Threshold.
          </p>
        </div>
        <span className="text-[11.5px] text-[#647084]">5-fold CV in Validation &amp; Audits</span>
      </div>
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[780px] border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-[rgba(148,163,184,0.1)] text-[11px] font-medium text-[#8b95a7]">
              <th className="px-5 py-3">Model</th>
              {['Acc', 'Prec', 'Recall', 'F1', 'FPR', 'ROC-AUC', 'FP / FN', 'Latency'].map((h) => (
                <th key={h} className="px-3 py-3 text-right">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {comparison.map((m) => {
              const isSelected = m.id === activeModelId
              const isSaved = m.id === savedModelId
              return (
                <tr
                  key={m.id}
                  onClick={() => onSelectModel?.(m.id)}
                  className={`border-t border-[rgba(148,163,184,0.07)] transition-colors ${
                    onSelectModel ? 'cursor-pointer' : ''
                  } ${isSelected ? 'bg-[#3b82f6]/[0.07]' : 'hover:bg-white/[0.02]'}`}
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: MODEL_COLORS[m.id] ?? '#94a3b8' }} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 font-semibold text-[#f1f5f9]">
                          <span>{m.name}</span>
                          {isSaved && (
                            <span className="text-[11px] font-medium text-[#6ee7b7]">· Saved Active</span>
                          )}
                          {!isSaved && isSelected && (
                            <span className="text-[11px] font-medium text-[#7dd3fc]">· Selected</span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#647084]">
                          {m.type} · {m.model_size_kb.toFixed(1)} KB
                        </div>
                      </div>
                    </div>
                  </td>
                  <Td>{m.accuracy.toFixed(2)}%</Td>
                  <Td>{m.precision.toFixed(2)}%</Td>
                  <Td>{m.recall.toFixed(2)}%</Td>
                  <Td strong>{m.f1.toFixed(2)}%</Td>
                  <Td tone={m.fpr < 1 ? 'good' : 'bad'}>{m.fpr.toFixed(2)}%</Td>
                  <Td>{m.roc_auc.toFixed(2)}%</Td>
                  <Td>
                    <span className="text-amber-300">{m.confusion_matrix.fp}</span>
                    <span className="text-[#475569]"> / </span>
                    <span className="text-rose-300">{m.confusion_matrix.fn}</span>
                  </Td>
                  <Td muted>{m.latency_ms.toFixed(2)} ms</Td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function RocPrCurves({ rocData, prData, comparison, activeModelId }: {
  rocData: Record<string, number>[]
  prData: Record<string, number>[]
  comparison: ModelComparisonRow[]
  activeModelId?: string
}) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <CurvePanel title="ROC Curve (TPR vs. FPR)" subtitle="Higher and closer to top-left indicates stronger separation." data={rocData} models={comparison} activeModelId={activeModelId} xLabel="FPR (%)" yLabel="TPR (%)" diagonal />
      <CurvePanel title="Precision-Recall Curve" subtitle="Shows precision trade-offs on imbalanced security traffic." data={prData} models={comparison} activeModelId={activeModelId} xLabel="Recall (%)" yLabel="Precision (%)" />
    </div>
  )
}

export function ThresholdTuningPanel({
  model,
  selectedModel,
  onSelectThreshold,
}: {
  model: ModelResponse
  selectedModel: ModelComparisonRow | null
  onSelectThreshold?: (t: number) => void
}) {
  const sweep = selectedModel?.threshold_tuning ?? model.threshold_tuning
  const recThresh = selectedModel?.recommended_threshold ?? model.recommended_threshold
  const testResult = selectedModel?.test_at_recommended_threshold
  const labelName = selectedModel?.threshold_tuning ? selectedModel.name : model.model
  if (!sweep || sweep.length === 0) return null

  const hasUnder1 = sweep.some((r) => r.fpr < 1.0)
  const leftMinRaw = Math.min(...sweep.map((r) => Math.min(r.recall, r.f1)))
  const leftMin = leftMinRaw >= 97.5 ? 97.5 : Math.max(0, Math.floor((leftMinRaw - 2) / 5) * 5)
  const fprMaxRaw = Math.max(...sweep.map((r) => r.fpr))
  const rightMax = fprMaxRaw <= 0.5 ? 0.5 : Math.min(100, Math.ceil(fprMaxRaw * 1.15))

  return (
    <div className="panel grid grid-cols-1 gap-6 p-5 lg:grid-cols-2">
      <div className="flex flex-col">
        <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#f1f5f9]">
          Threshold Tuning — {labelName}
        </h3>
        <p className="mt-0.5 mb-4 text-[12px] text-[#8b95a7]">
          Best validation F1{hasUnder1 ? ' with FPR < 1%' : ' across sweep'}:{' '}
          <span className="font-mono font-medium text-[#6ee7b7]">
            t={recThresh?.threshold.toFixed(2) ?? '0.50'}
          </span>{' '}
          (Recall {recThresh?.recall.toFixed(2)}%, FPR {recThresh?.fpr.toFixed(2)}%).
        </p>
        {testResult && (
          <p className="mb-3 text-[12px] text-[#8b95a7]">
            Separate test at this threshold: F1 {testResult.f1.toFixed(2)}%, FPR {testResult.fpr.toFixed(2)}%.
          </p>
        )}
        <div className="h-60 w-full flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={sweep} margin={{ top: 8, right: 6, left: 0, bottom: 18 }}>
              <CartesianGrid stroke="rgba(148,163,184,0.1)" strokeDasharray="3 3" />
              <XAxis dataKey="threshold" stroke="#647084" tick={{ fontSize: 10 }} label={{ value: 'Decision Threshold', position: 'insideBottom', offset: -12, fill: '#647084', fontSize: 10 }} />
              <YAxis yAxisId="left" domain={[leftMin, 100]} stroke="#38bdf8" tick={{ fontSize: 10 }} tickFormatter={(v) => `${Number(v).toFixed(leftMin === 97.5 ? 1 : 0)}%`} width={46} />
              <YAxis yAxisId="right" orientation="right" domain={[0, rightMax]} stroke="#f43f5e" tick={{ fontSize: 10 }} tickFormatter={(v) => `${Number(v).toFixed(rightMax <= 0.5 ? 2 : 1)}%`} width={46} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Line yAxisId="left" type="monotone" dataKey="recall" name="Recall (%)" stroke="#38bdf8" strokeWidth={2} dot={{ r: 2.5 }} />
              <Line yAxisId="left" type="monotone" dataKey="f1" name="F1 (%)" stroke="#10b981" strokeWidth={2} dot={false} />
              <Line yAxisId="right" type="monotone" dataKey="fpr" name="FPR (%)" stroke="#f43f5e" strokeWidth={2} dot={{ r: 2.5 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#8b95a7]">
          <LegendDot color="#38bdf8" label="Recall (left)" />
          <LegendDot color="#10b981" label="F1 (left)" />
          <LegendDot color="#f43f5e" label="FPR (right)" />
        </div>
      </div>

      <div className="scroll-thin overflow-x-auto">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <span className="text-[12px] font-medium text-[#cbd5e1]">Operating Points</span>
          {onSelectThreshold && (
            <span className="text-[11px] text-[#647084]">Click a row to load into slider above</span>
          )}
        </div>
        <table className="w-full min-w-[380px] text-left text-[12px]">
          <thead>
            <tr className="border-b border-[rgba(148,163,184,0.14)] text-[11px] text-[#647084]">
              <th className="py-2 pr-2">Thresh</th>
              {['Prec', 'Recall', 'F1', 'FPR', 'FP / FN'].map((h) => <th key={h} className="px-2 py-2 text-right">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {sweep.map((r) => {
              const rec = recThresh?.threshold === r.threshold
              return (
                <tr
                  key={r.threshold}
                  onClick={() => onSelectThreshold?.(Number(r.threshold.toFixed(2)))}
                  className={`border-t border-[rgba(148,163,184,0.08)] transition-colors ${
                    onSelectThreshold ? 'cursor-pointer hover:bg-white/[0.03]' : ''
                  } ${rec ? 'bg-emerald-500/[0.07]' : ''}`}
                >
                  <td className="py-2 pr-2 font-mono font-semibold tabular-nums text-[#f1f5f9]">
                    {r.threshold.toFixed(2)}
                    {rec && <span className="ml-1.5 text-[10.5px] font-normal text-[#6ee7b7]">best</span>}
                  </td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">{r.precision.toFixed(2)}%</td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">{r.recall.toFixed(2)}%</td>
                  <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">{r.f1.toFixed(2)}%</td>
                  <td className={`px-2 py-2 text-right font-mono tabular-nums ${r.fpr < 1 ? 'text-[#6ee7b7]' : 'text-[#fda4af]'}`}>{r.fpr.toFixed(2)}%</td>
                  <td className="pl-2 py-2 text-right font-mono tabular-nums text-[#94a3b8]">{r.fp} / {r.fn}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
