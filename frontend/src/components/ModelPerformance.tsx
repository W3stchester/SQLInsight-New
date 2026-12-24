import { useEffect, useMemo, useState } from 'react'
import { compactNumber } from '../lib/format'
import type { DetectionSettings, ModelResponse } from '../types'
import { Skeleton } from './ui'
import { ComparisonTable, RocPrCurves, ThresholdTuningPanel } from './model/EvaluationCharts'
import CustomTrainingPanel from './model/CustomTrainingPanel'
import ExternalDatasetPanel from './model/ExternalDatasetPanel'
import LeakageAndGroupPanels from './model/LeakageAndGroupPanels'
import ModelConfigCard from './model/ModelConfigCard'
import { ConfusionGrid, mergeCurves } from './model/shared'

type ModelLabTab = 'overview' | 'curves' | 'validation' | 'external'

const SUB_TABS: Array<{ id: ModelLabTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'curves', label: 'Curves & Threshold' },
  { id: 'validation', label: 'Validation & Audits' },
  { id: 'external', label: 'External Testing' },
]

export default function ModelPerformance({
  model,
  modelVersion = 0,
  onModelChanged,
  detectionSettings = null,
  onDetectionSettingsChange,
}: {
  model: ModelResponse | null
  modelVersion?: number
  onModelChanged?: () => void
  detectionSettings?: DetectionSettings | null
  onDetectionSettingsChange?: (next: DetectionSettings) => void
}) {
  const comparison = model?.comparison ?? []
  const rocData = useMemo(() => (comparison.length ? mergeCurves(comparison, 'roc_curve') : []), [comparison])
  const prData = useMemo(() => (comparison.length ? mergeCurves(comparison, 'pr_curve') : []), [comparison])

  const [subTab, setSubTab] = useState<ModelLabTab>('overview')
  const [defaultModelId, setDefaultModelId] = useState(detectionSettings?.default_model_id ?? 'logistic_regression')
  const [defaultThreshold, setDefaultThreshold] = useState(detectionSettings?.default_threshold ?? 0.5)

  useEffect(() => {
    if (!detectionSettings) return
    setDefaultModelId(detectionSettings.default_model_id)
    setDefaultThreshold(detectionSettings.default_threshold)
  }, [detectionSettings?.default_model_id, detectionSettings?.default_threshold])

  const modelChoices = detectionSettings?.available_models ?? [
    { id: 'logistic_regression', name: 'Logistic Regression' },
    { id: 'complement_nb', name: 'Complement Naive Bayes' },
    { id: 'random_forest', name: 'Random Forest' },
    { id: 'xgboost', name: 'XGBoost' },
    { id: 'regex_baseline', name: 'Regex Baseline' },
  ]

  const savedModelId = detectionSettings?.default_model_id ?? defaultModelId
  const selectedModel = comparison.find((m) => m.id === defaultModelId) ?? comparison[0] ?? null
  const isUnsavedSelection = defaultModelId !== savedModelId
  const savedModelName = modelChoices.find((m) => m.id === savedModelId)?.name ?? savedModelId
  const activeRecThreshold = selectedModel?.recommended_threshold?.threshold ?? model?.recommended_threshold?.threshold
  const dataset = model?.dataset
  const hardNegCount = model?.hard_negative_augmentation?.count ?? 0

  return (
    <section id="model" className="scroll-mt-20 space-y-5">
      <ModelConfigCard
        defaultModelId={defaultModelId}
        defaultThreshold={defaultThreshold}
        onModelIdChange={setDefaultModelId}
        onThresholdChange={setDefaultThreshold}
        recommendedThreshold={activeRecThreshold}
        modelChoices={modelChoices}
        detectionSettings={detectionSettings}
        onDetectionSettingsChange={onDetectionSettingsChange}
      />

      <CustomTrainingPanel
        activeDatasetFile={dataset?.file}
        isCustomDataset={dataset?.is_custom}
        onModelChanged={onModelChanged}
      />

      {/* Clean segmented sub-tab navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgba(148,163,184,0.12)] pb-3">
        <div
          role="tablist"
          aria-label="Model Lab sections"
          className="inline-flex flex-wrap items-center gap-1 rounded-md border border-[rgba(148,163,184,0.14)] bg-[#0c1017] p-1"
        >
          {SUB_TABS.map((t) => {
            const active = subTab === t.id
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(t.id)}
                className={`whitespace-nowrap rounded px-3.5 py-1.5 text-[12.5px] font-medium transition ${
                  active
                    ? 'bg-[#1e293b] text-[#f8fafc] shadow-sm'
                    : 'text-[#8b95a7] hover:text-[#e2e8f0]'
                }`}
              >
                {t.label}
              </button>
            )
          })}
        </div>

        {model && (
          <div className="text-[12px] text-[#647084]">
            <span>sklearn {model.sklearn_version ?? '1.2'}</span>
            <span aria-hidden="true" className="mx-1.5 text-[#334155]">·</span>
            <span className="font-mono tabular-nums">{compactNumber(model.features.n_features)} features</span>
          </div>
        )}
      </div>

      {/* Unified Train / Test Provenance Strip (consistent across Overview, Curves & Threshold, Validation & Audits) */}
      {subTab !== 'external' && dataset && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-relaxed text-[#8b95a7]">
          <span className="inline-flex flex-wrap items-baseline gap-1.5">
            <strong className="font-medium text-[#cbd5e1]">Dataset:</strong>
            <code className="font-mono text-[#e2e8f0]">{dataset.file}</code>
            <span aria-hidden="true" className="text-[#475569]">·</span>
            <span className={dataset.is_custom ? 'font-medium text-[#7dd3fc]' : 'text-[#6ee7b7]'}>
              {dataset.is_custom ? 'Custom' : 'Default'}
            </span>
            <span aria-hidden="true" className="text-[#475569]">·</span>
            <span className="font-mono tabular-nums text-[#94a3b8]">80% Train / 20% Test</span>
          </span>
          <span aria-hidden="true" className="text-[#475569]">·</span>
          <span>
            <strong className="font-medium text-[#cbd5e1]">Train:</strong>{' '}
            <span className="font-mono tabular-nums text-[#94a3b8]">
              {dataset.train_size.toLocaleString()}
              {hardNegCount > 0 ? ` + ${hardNegCount.toLocaleString()} hard negatives` : ''}
            </span>
          </span>
          <span aria-hidden="true" className="text-[#475569]">·</span>
          <span>
            <strong className="font-medium text-[#cbd5e1]">Test:</strong>{' '}
            <span className="font-mono tabular-nums text-[#94a3b8]">
              {dataset.test_size.toLocaleString()} unseen rows (
              <span className="text-[#6ee7b7]">{dataset.leakage_overlap} overlap</span>)
            </span>
          </span>
          <span aria-hidden="true" className="text-[#475569]">·</span>
          <span className="font-mono tabular-nums text-[#647084]">
            {dataset.unique_rows.toLocaleString()} unique / {dataset.raw_rows.toLocaleString()} raw
          </span>
        </div>
      )}

      {!model ? (
        <div className="space-y-4">
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <div role="tabpanel" className="space-y-5">
          {subTab === 'overview' && selectedModel && (
            <>
              <div className="panel p-5">
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[#f1f5f9]">
                      Active Model Summary — {selectedModel.name}
                    </h3>
                    <p className="mt-0.5 text-[12px] text-[#8b95a7]">
                      Evaluated on {compactNumber(selectedModel.samples)} unseen held-out samples at{' '}
                      <span className="font-mono tabular-nums text-[#cbd5e1]">t=0.50</span>
                      {isUnsavedSelection && (
                        <span className="text-[#7dd3fc]">
                          {' '}· Unsaved preview (saved active: {savedModelName})
                        </span>
                      )}
                    </p>
                  </div>
                  <span className="font-mono text-[11.5px] tabular-nums text-[#647084]">
                    {selectedModel.type} · {selectedModel.model_size_kb.toFixed(1)} KB
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[rgba(148,163,184,0.12)] bg-[rgba(148,163,184,0.12)] lg:col-span-6">
                    {[
                      { label: 'F1 Score', value: `${selectedModel.f1.toFixed(2)}%`, sub: `Accuracy ${selectedModel.accuracy.toFixed(2)}%`, accent: 'text-[#f8fafc]' },
                      { label: 'Recall', value: `${selectedModel.recall.toFixed(2)}%`, sub: `Precision ${selectedModel.precision.toFixed(2)}%`, accent: 'text-[#f8fafc]' },
                      { label: 'FPR', value: `${selectedModel.fpr.toFixed(2)}%`, sub: `Latency ${selectedModel.latency_ms.toFixed(2)} ms`, accent: selectedModel.fpr < 1 ? 'text-[#6ee7b7]' : 'text-[#fda4af]' },
                      { label: 'ROC-AUC', value: `${selectedModel.roc_auc.toFixed(2)}%`, sub: `PR-AUC ${selectedModel.pr_auc.toFixed(2)}%`, accent: 'text-[#7dd3fc]' },
                    ].map((k) => (
                      <div key={k.label} className="flex flex-col justify-center bg-[#0c1017] px-3.5 py-3">
                        <div className="text-[11px] font-medium text-[#8b95a7]">{k.label}</div>
                        <div className={`mt-1 font-mono text-[20px] font-semibold leading-tight tabular-nums ${k.accent}`}>{k.value}</div>
                        <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[#647084]">{k.sub}</div>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col lg:col-span-6">
                    <ConfusionGrid cm={selectedModel.confusion_matrix} />
                  </div>
                </div>
              </div>

              {comparison.length > 0 && (
                <ComparisonTable
                  comparison={comparison}
                  activeModelId={defaultModelId}
                  savedModelId={savedModelId}
                  onSelectModel={setDefaultModelId}
                />
              )}
            </>
          )}

          {subTab === 'curves' && (
            <>
              {rocData.length > 0 && (
                <RocPrCurves
                  rocData={rocData}
                  prData={prData}
                  comparison={comparison}
                  activeModelId={defaultModelId}
                />
              )}
              <ThresholdTuningPanel
                model={model}
                selectedModel={selectedModel}
                onSelectThreshold={setDefaultThreshold}
              />
            </>
          )}

          {subTab === 'validation' && <LeakageAndGroupPanels model={model} />}

          {subTab === 'external' && (
            <ExternalDatasetPanel
              modelId={defaultModelId}
              threshold={defaultThreshold}
              modelChoices={modelChoices}
              refreshKey={modelVersion}
            />
          )}
        </div>
      )}

      <p className="text-[11.5px] text-[#647084]">
        {model?.attack_type_note ?? 'Attack type labels are assigned via post-detection rule tagging (Regex), not multi-class ML.'}
        <span aria-hidden="true" className="mx-1.5 text-[#334155]">·</span>
        Reproducible via <code className="font-mono text-[#94a3b8]">python3 ml/train_model.py</code>.
      </p>
    </section>
  )
}
