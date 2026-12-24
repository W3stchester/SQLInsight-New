import { useState } from 'react'
import { AlertCircle, Check, Loader2 } from 'lucide-react'
import { saveDetectionSettings } from '../../lib/api'
import type { DetectionSettings } from '../../types'
import { Card } from '../ui'

export default function ModelConfigCard({
  defaultModelId,
  defaultThreshold,
  onModelIdChange,
  onThresholdChange,
  recommendedThreshold,
  modelChoices,
  detectionSettings,
  onDetectionSettingsChange,
}: {
  defaultModelId: string
  defaultThreshold: number
  onModelIdChange: (id: string) => void
  onThresholdChange: (t: number) => void
  recommendedThreshold?: number
  modelChoices: Array<{ id: string; name: string }>
  detectionSettings: DetectionSettings | null
  onDetectionSettingsChange?: (next: DetectionSettings) => void
}) {
  const [savingEngine, setSavingEngine] = useState(false)
  const [engineMsg, setEngineMsg] = useState<string | null>(null)
  const [engineErr, setEngineErr] = useState<string | null>(null)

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
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
            Default Model &amp; Threshold
          </h2>
          <p className="mt-0.5 text-[12.5px] text-[#8b95a7]">
            Applies to future scans only. Existing events keep their own recorded model and threshold.
          </p>
        </div>
        <div className="flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[#94a3b8]">
          <span>Active:</span>
          <span className="font-medium text-[#e2e8f0]">
            {modelChoices.find((m) => m.id === (detectionSettings?.default_model_id ?? defaultModelId))?.name ?? defaultModelId}
          </span>
          <span aria-hidden="true" className="text-[#475569]">·</span>
          <span className="font-mono tabular-nums text-[#7dd3fc]">
            t={(detectionSettings?.default_threshold ?? defaultThreshold).toFixed(2)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-12">
        <div className="md:col-span-4">
          <label htmlFor="global-model-select" className="mb-1.5 block text-[12px] font-medium text-[#cbd5e1]">
            Default model
          </label>
          <select
            id="global-model-select"
            value={defaultModelId}
            onChange={(e) => onModelIdChange(e.target.value)}
            className="h-10 w-full rounded-md border border-[rgba(148,163,184,0.18)] bg-[#0c1017] px-3 text-[13px] text-[#f1f5f9] outline-none transition focus:border-[rgba(96,165,250,0.55)]"
          >
            {modelChoices.map((m) => (
              <option key={m.id} value={m.id}>{m.name}</option>
            ))}
          </select>
        </div>

        <div className="md:col-span-6">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-[12px]">
            <label htmlFor="global-threshold-slider" className="font-medium text-[#cbd5e1]">
              Decision threshold
            </label>
            <div className="flex items-center gap-3 text-[11.5px]">
              <button
                type="button"
                onClick={() => onThresholdChange(0.5)}
                className="font-mono text-[#94a3b8] transition hover:text-[#f1f5f9]"
              >
                0.50
              </button>
              {typeof recommendedThreshold === 'number' && (
                <>
                  <span aria-hidden="true" className="text-[#334155]">·</span>
                  <button
                    type="button"
                    onClick={() => onThresholdChange(Number(recommendedThreshold.toFixed(2)))}
                    className="font-mono text-[#7dd3fc] transition hover:text-[#bae6fd]"
                  >
                    Best F1 ({recommendedThreshold.toFixed(2)})
                  </button>
                </>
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
              onChange={(e) => onThresholdChange(Number(e.target.value))}
              style={{ ['--range-pct' as string]: `${((defaultThreshold - 0.05) / 0.9) * 100}%` }}
              className="range-slider flex-1 cursor-pointer"
            />
            <span className="w-11 text-right font-mono text-[13px] font-semibold tabular-nums text-[#f1f5f9]">
              {defaultThreshold.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="md:col-span-2">
          <button
            type="button"
            disabled={savingEngine}
            onClick={() => void handleSaveEngine()}
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-[#3b82f6] px-4 text-[13px] font-semibold text-white transition hover:bg-[#2563eb] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {savingEngine && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Save</span>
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
  )
}
