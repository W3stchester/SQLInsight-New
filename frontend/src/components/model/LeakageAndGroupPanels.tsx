import type { ModelResponse } from '../../types'
import { CATEGORY_LABELS, Panel } from './shared'

export default function LeakageAndGroupPanels({ model }: { model: ModelResponse }) {
  return (
    <div className="space-y-5">
      {model.dataset?.bias_audit && (
        <div className="border-b border-[rgba(148,163,184,0.12)] pb-3 text-[12px] text-[#8b95a7]">
          <span className="font-medium text-[#cbd5e1]">Benign class bias audit</span>
          <span aria-hidden="true" className="mx-2 text-[#334155]">·</span>
          <span className="font-mono tabular-nums text-[#94a3b8]">{model.dataset.bias_audit.benign_with_select.toLocaleString()}</span> contain <code className="font-mono">SELECT</code>
          <span aria-hidden="true" className="mx-1.5 text-[#334155]">·</span>
          <span className="font-mono tabular-nums text-[#94a3b8]">{model.dataset.bias_audit.benign_with_union_select.toLocaleString()}</span> contain <code className="font-mono">UNION SELECT</code>
          <span aria-hidden="true" className="mx-1.5 text-[#334155]">·</span>
          <span className="font-mono tabular-nums text-[#94a3b8]">{model.dataset.bias_audit.benign_with_wp_prefix.toLocaleString()}</span> contain <code className="font-mono">wp_</code> (WordPress)
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {model.cross_validation && (
          <Panel
            title="5-Fold Stratified Cross-Validation"
            subtitle="Mean ± standard deviation across stratified folds."
          >
            <table className="w-full min-w-[400px] text-left text-[12px]">
              <thead>
                <tr className="border-b border-[rgba(148,163,184,0.12)] text-[11px] text-[#647084]">
                  <th className="py-2 pr-2">Model</th>
                  <th className="px-2 py-2 text-right">F1</th>
                  <th className="px-2 py-2 text-right">Recall</th>
                  <th className="pl-2 py-2 text-right">ROC-AUC</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(model.cross_validation).map(([name, cv]) => (
                  <tr key={name} className="border-t border-[rgba(148,163,184,0.08)]">
                    <td className="py-2.5 pr-2 font-medium text-[#e2e8f0]">{name}</td>
                    <td className="px-2 py-2.5 text-right font-mono tabular-nums text-[#cbd5e1]">{cv.f1.mean.toFixed(2)} ± {cv.f1.std.toFixed(2)}%</td>
                    <td className="px-2 py-2.5 text-right font-mono tabular-nums text-[#cbd5e1]">{cv.recall.mean.toFixed(2)} ± {cv.recall.std.toFixed(2)}%</td>
                    <td className="pl-2 py-2.5 text-right font-mono tabular-nums text-[#7dd3fc]">{cv.roc_auc.mean.toFixed(2)} ± {cv.roc_auc.std.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}

        {model.group_evaluation && (
          <Panel
            title="Group-Based Evaluation"
            right={`${model.group_evaluation.unique_groups.toLocaleString()} groups · 0 overlap`}
            subtitle={model.group_evaluation.grouping_method}
          >
            <table className="w-full min-w-[440px] text-left text-[12px]">
              <thead>
                <tr className="border-b border-[rgba(148,163,184,0.12)] text-[11px] text-[#647084]">
                  <th className="py-2 pr-2">Model</th>
                  <th className="px-2 py-2 text-right">GSS F1</th>
                  <th className="px-2 py-2 text-right">GSS FPR</th>
                  <th className="px-2 py-2 text-right">GroupKFold F1</th>
                  <th className="pl-2 py-2 text-right">GroupKFold AUC</th>
                </tr>
              </thead>
              <tbody>
                {model.group_evaluation.shuffle_split.map((row) => {
                  const gcv = model.group_evaluation!.group_kfold[row.name]
                  return (
                    <tr key={row.id} className="border-t border-[rgba(148,163,184,0.08)]">
                      <td className="py-2.5 pr-2 font-medium text-[#e2e8f0]">{row.name}</td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-[#6ee7b7]">{row.f1.toFixed(2)}%</td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-[#cbd5e1]">{row.fpr.toFixed(2)}%</td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-[#cbd5e1]">
                        {gcv ? `${gcv.f1.mean.toFixed(2)} ± ${gcv.f1.std.toFixed(2)}%` : '—'}
                      </td>
                      <td className="pl-2 py-2.5 text-right font-mono tabular-nums text-[#7dd3fc]">
                        {gcv ? `${gcv.roc_auc.mean.toFixed(2)} ± ${gcv.roc_auc.std.toFixed(2)}%` : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Panel>
        )}

        {model.similarity_audit && (
          <Panel
            title="Near-Duplicate & Leakage Audit"
            right={`Mean max cosine: ${model.similarity_audit.mean_max_cosine.toFixed(3)}`}
            subtitle={`Template-skeleton overlap (Test → Train): ${model.similarity_audit.template_overlap.all_pct.toFixed(1)}% all · ${model.similarity_audit.template_overlap.malicious_pct.toFixed(1)}% malicious · ${model.similarity_audit.template_overlap.benign_pct.toFixed(1)}% benign${model.similarity_audit.cosine_sample_size ? ` · Cosine sampled on ${model.similarity_audit.cosine_sample_size.toLocaleString()} test rows` : ''}`}
          >
            <table className="w-full min-w-[360px] text-left text-[12px]">
              <thead>
                <tr className="border-b border-[rgba(148,163,184,0.12)] text-[11px] text-[#647084]">
                  <th className="py-2 pr-2">Cosine ≥</th>
                  <th className="px-2 py-2 text-right">All Test</th>
                  <th className="px-2 py-2 text-right">Malicious</th>
                  <th className="pl-2 py-2 text-right">Benign</th>
                </tr>
              </thead>
              <tbody>
                {model.similarity_audit.cosine_near_duplicates.map((row) => (
                  <tr key={row.threshold} className="border-t border-[rgba(148,163,184,0.08)]">
                    <td className="py-2 pr-2 font-mono font-semibold tabular-nums text-[#f1f5f9]">{row.threshold.toFixed(2)}</td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums text-[#cbd5e1]">{row.all_pct.toFixed(1)}% ({row.all_count.toLocaleString()})</td>
                    <td className="px-2 py-2 text-right font-mono tabular-nums text-amber-300">{row.malicious_pct.toFixed(1)}%</td>
                    <td className="pl-2 py-2 text-right font-mono tabular-nums text-[#94a3b8]">{row.benign_pct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}

        {model.ablation && (
          <Panel
            title="Normalization Ablation (Logistic Regression)"
            right={`${model.ablation.obfuscation_samples} evasion cases`}
            subtitle="Held-out F1 and obfuscation recall before vs. after decoding."
          >
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[rgba(148,163,184,0.12)] text-[11px] text-[#647084]">
                  <th className="py-2 pr-2">Input</th>
                  <th className="px-2 py-2 text-right">Held-Out F1</th>
                  <th className="px-2 py-2 text-right">Evasion Acc</th>
                  <th className="px-2 py-2 text-right">Evasion Rec</th>
                  <th className="pl-2 py-2 text-right">FPR</th>
                </tr>
              </thead>
              <tbody>
                {(['raw', 'normalized'] as const).map((k) => {
                  const v = model.ablation![k]
                  return (
                    <tr key={k} className="border-t border-[rgba(148,163,184,0.08)]">
                      <td className="py-2.5 pr-2 font-medium text-[#e2e8f0]">{k === 'raw' ? 'Raw input' : 'Normalized'}</td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-[#cbd5e1]">{v.held_out.f1.toFixed(2)}%</td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums text-[#cbd5e1]">{v.obfuscation.accuracy.toFixed(1)}%</td>
                      <td className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${k === 'normalized' ? 'text-[#6ee7b7]' : 'text-[#cbd5e1]'}`}>{v.obfuscation.recall.toFixed(1)}%</td>
                      <td className="pl-2 py-2.5 text-right font-mono tabular-nums text-[#cbd5e1]">{v.obfuscation.fpr.toFixed(1)}%</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[rgba(148,163,184,0.08)] pt-2.5 text-[11px] text-[#8b95a7]">
              {Object.entries(model.ablation.normalized.obfuscation.by_category).map(([cat, s], idx) => (
                <span key={cat} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  {idx > 0 && <span aria-hidden="true" className="mr-1.5 text-[#334155]">·</span>}
                  <span className="font-sans text-[#94a3b8]">{CATEGORY_LABELS[cat] ?? cat}</span>
                  <span className="text-[#e2e8f0]">{s.correct}/{s.total}</span>
                </span>
              ))}
            </div>
          </Panel>
        )}
      </div>

      {model.ood_benchmark && (
        <Panel
          title="Curated OOD Stress Benchmark"
          right={`${model.ood_benchmark.samples} unseen cases`}
          subtitle={model.ood_benchmark.note}
        >
          <table className="w-full min-w-[360px] text-left text-[12px]">
            <thead>
              <tr className="border-b border-[rgba(148,163,184,0.12)] text-[11px] text-[#647084]">
                <th className="py-2 pr-2">Model</th>
                {['Acc', 'F1', 'FPR', 'FP / FN'].map((h) => <th key={h} className="px-2 py-2 text-right">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {model.ood_benchmark.models.map((r) => (
                <tr key={r.id} className="border-t border-[rgba(148,163,184,0.08)]">
                  <td className="py-2.5 pr-2 font-medium text-[#e2e8f0]">{r.name}</td>
                  <td className="px-2 py-2.5 text-right font-mono tabular-nums text-[#cbd5e1]">{r.accuracy.toFixed(1)}%</td>
                  <td className="px-2 py-2.5 text-right font-mono font-semibold tabular-nums text-[#f1f5f9]">{r.f1.toFixed(1)}%</td>
                  <td className="px-2 py-2.5 text-right font-mono tabular-nums text-[#6ee7b7]">{r.fpr.toFixed(1)}%</td>
                  <td className="pl-2 py-2.5 text-right font-mono tabular-nums text-[#94a3b8]">{r.confusion_matrix.fp} / {r.confusion_matrix.fn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </div>
  )
}
