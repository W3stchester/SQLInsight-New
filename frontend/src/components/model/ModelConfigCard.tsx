import { useState } from 'react'
import { AlertCircle, Check, Loader2, Sliders } from 'lucide-react'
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
            onChange={(e) => onModelIdChange(e.target.value)}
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
                onClick={() => onThresholdChange(0.5)}
                className="rounded border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2 py-0.5 font-mono text-[10.5px] text-[#94a3b8] transition hover:text-[#f1f5f9]"
              >
                0.50
              </button>
              {typeof recommendedThreshold === 'number' && (
                <button
                  type="button"
                  onClick={() => onThresholdChange(Number(recommendedThreshold.toFixed(2)))}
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
              onChange={(e) => onThresholdChange(Number(e.target.value))}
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
  )
}
