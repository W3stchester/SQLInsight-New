import { BrainCircuit, Info } from 'lucide-react'
import type { ConfusionMatrix, ModelResponse } from '../types'
import { compactNumber } from '../lib/format'
import { Card, SectionHeader, Skeleton } from './ui'

export default function ModelPerformance({
  model,
}: {
  model: ModelResponse | null
}) {
  return (
    <section id="model">
      <Card className="p-5">
        <SectionHeader
          eyebrow="Classifier"
          title="Model Performance"
          subtitle={
            model
              ? `${model.model} · ${compactNumber(
                  model.features.n_features,
                )} features`
              : 'Evaluation metrics'
          }
          right={
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#93c5fd]">
              <BrainCircuit className="h-4 w-4 text-[#3b82f6]" />
              {model?.model ?? 'LogisticRegression'}
            </span>
          }
        />

        {!model ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <Skeleton className="h-40 w-full lg:col-span-2" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Headline metrics + experiment comparison */}
            <div className="space-y-4 lg:col-span-2">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Metric label="Accuracy" value={model.headline.accuracy} />
                <Metric label="Precision" value={model.headline.precision} />
                <Metric label="Recall" value={model.headline.recall} />
                <Metric label="F1 Score" value={model.headline.f1} />
              </div>

              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#647084]">
                  Experiment comparison
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <ExperimentBlock
                    title="Experiment 1"
                    tag="in-distribution"
                    accuracy={model.experiment_1.accuracy}
                    precision={model.experiment_1.precision}
                    recall={model.experiment_1.recall}
                    f1={model.experiment_1.f1}
                    samples={model.experiment_1.samples}
                    accent="blue"
                  />
                  <ExperimentBlock
                    title="Experiment 2"
                    tag="unseen generalisation"
                    accuracy={model.experiment_2_unseen.accuracy}
                    precision={model.experiment_2_unseen.precision}
                    recall={model.experiment_2_unseen.recall}
                    f1={model.experiment_2_unseen.f1}
                    samples={model.experiment_2_unseen.samples}
                    accent="mint"
                  />
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-3 text-[12px] text-[#8b95a7]">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#38bdf8]" />
                <span>
                  Outperforms the thesis baseline{' '}
                  <span className="font-semibold text-[#cbd5e1]">
                    (84.51% → 90.35%
                  </span>{' '}
                  on unseen data), demonstrating strong generalisation beyond the
                  training distribution.
                </span>
              </div>
            </div>

            {/* Confusion matrix */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#647084]">
                  Confusion Matrix
                </span>
                <span className="font-mono text-[11px] text-[#647084]">
                  Exp 1 · {compactNumber(model.experiment_1.samples)} test
                </span>
              </div>
              <ConfusionGrid cm={model.experiment_1.confusion_matrix} />
            </div>
          </div>
        )}
      </Card>
    </section>
  )
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-3.5">
      <div className="text-[12px] font-medium text-[#8b95a7]">{label}</div>
      <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#f1f5f9]">
        {value.toFixed(2)}
        <span className="text-sm font-medium text-[#38bdf8]">%</span>
      </div>
    </div>
  )
}

function ExperimentBlock({
  title,
  tag,
  accuracy,
  precision,
  recall,
  f1,
  samples,
  accent,
}: {
  title: string
  tag: string
  accuracy: number
  precision: number
  recall: number
  f1: number
  samples: number
  accent: 'blue' | 'mint'
}) {
  const dot = accent === 'blue' ? 'bg-[#38bdf8]' : 'bg-[#10b981]'
  return (
    <div className="rounded-md border border-[rgba(148,163,184,0.13)] bg-[#0e121a] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${dot}`} />
          <span className="text-[13.5px] font-semibold text-[#f1f5f9]">
            {title}
          </span>
        </div>
        <span className="text-[11px] text-[#647084]">{tag}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
        <Row k="Accuracy" v={accuracy} />
        <Row k="Precision" v={precision} />
        <Row k="Recall" v={recall} />
        <Row k="F1" v={f1} />
      </div>
      <div className="mt-3 border-t border-[rgba(148,163,184,0.1)] pt-2 font-mono text-[11px] text-[#647084]">
        {compactNumber(samples)} samples evaluated
      </div>
    </div>
  )
}

function Row({ k, v }: { k: string; v: number }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[#8b95a7]">{k}</span>
      <span className="font-mono font-semibold tabular-nums text-[#f1f5f9]">
        {v.toFixed(2)}%
      </span>
    </div>
  )
}

function ConfusionGrid({ cm }: { cm: ConfusionMatrix }) {
  const cells = [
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
    {
      label: 'True Positive',
      value: cm.tp,
      sub: 'Attack → Attack',
      tone: 'good',
    },
  ]
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {cells.map((c) => (
        <div
          key={c.label}
          className={`rounded-md border p-3 ${
            c.tone === 'good'
              ? 'border-[rgba(16,185,129,0.22)] bg-emerald-500/[0.06]'
              : 'border-[rgba(244,63,94,0.22)] bg-rose-500/[0.06]'
          }`}
        >
          <div
            className={`font-mono text-xl font-bold tabular-nums ${
              c.tone === 'good' ? 'text-[#6ee7b7]' : 'text-[#fda4af]'
            }`}
          >
            {compactNumber(c.value)}
          </div>
          <div className="mt-0.5 text-[11.5px] font-semibold text-[#cbd5e1]">
            {c.label}
          </div>
          <div className="text-[10.5px] text-[#647084]">{c.sub}</div>
        </div>
      ))}
    </div>
  )
}
