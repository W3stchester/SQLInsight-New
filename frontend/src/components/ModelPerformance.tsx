import { useEffect, useMemo, useState } from 'react'
import { BrainCircuit, Info, ShieldCheck } from 'lucide-react'
import { compactNumber } from '../lib/format'
import type { DetectionSettings, ModelResponse } from '../types'
import { Card, Skeleton } from './ui'
import { ComparisonTable, RocPrCurves, ThresholdTuningPanel } from './model/EvaluationCharts'
import ExternalDatasetPanel from './model/ExternalDatasetPanel'
import LeakageAndGroupPanels from './model/LeakageAndGroupPanels'
import ModelConfigCard from './model/ModelConfigCard'
import { ConfusionGrid, mergeCurves, Metric } from './model/shared'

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
    { id: 'hist_gradient_boosting', name: 'HistGradientBoosting (GBDT)' },
    { id: 'regex_baseline', name: 'Regex Baseline' },
  ]

  return (
    <section id="model" className="scroll-mt-20 space-y-4">
      <ModelConfigCard
        defaultModelId={defaultModelId}
        defaultThreshold={defaultThreshold}
        onModelIdChange={setDefaultModelId}
        onThresholdChange={setDefaultThreshold}
        recommendedThreshold={model?.recommended_threshold?.threshold}
        modelChoices={modelChoices}
        detectionSettings={detectionSettings}
        onDetectionSettingsChange={onDetectionSettingsChange}
      />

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

            {comparison.length > 0 && <ComparisonTable comparison={comparison} />}
            {rocData.length > 0 && <RocPrCurves rocData={rocData} prData={prData} comparison={comparison} />}
            <LeakageAndGroupPanels model={model} />
            <ThresholdTuningPanel model={model} />

            <ExternalDatasetPanel
              modelId={defaultModelId}
              threshold={defaultThreshold}
              modelChoices={modelChoices}
            />

            <div className="flex items-start gap-2 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0c1017] px-3.5 py-2.5 text-[11.5px] text-[#8b95a7]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
              <span>
                <strong className="text-[#cbd5e1]">Transparency Note:</strong>{' '}
                {model.attack_type_note ?? 'Attack type labels are assigned via post-detection rule tagging (Regex), NOT multi-class ML.'}{' '}
                Reproducible via <code className="font-mono text-[#e2e8f0]">python3 ml/train_model.py</code>.
              </span>
            </div>
          </div>
        )}
      </Card>
    </section>
  )
}
