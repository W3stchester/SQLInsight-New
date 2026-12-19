import { Shield } from 'lucide-react'
import type { HealthResponse, ModelResponse } from '../types'

export default function Footer({
  health,
  model,
}: {
  health: HealthResponse | null
  model: ModelResponse | null
}) {
  return (
    <footer className="mt-auto border-t border-[rgba(148,163,184,0.13)] py-5">
      <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-2 px-4 text-[12px] text-[#647084] sm:flex-row sm:px-6 lg:px-8">
        <div className="flex items-center gap-2">
          <Shield className="h-3.5 w-3.5 text-[#3b82f6]" />
          <span className="font-semibold text-[#8b95a7]">SQL-Sniffer</span>
          <span>- ML-powered SQL injection IDS</span>
        </div>
        <div className="flex items-center gap-3 font-mono text-[11.5px]">
          {model && <span>{model.model}</span>}
          {health && <span>v{health.version}</span>}
        </div>
      </div>
    </footer>
  )
}
