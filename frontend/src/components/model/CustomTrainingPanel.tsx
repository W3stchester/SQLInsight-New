import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, Loader2, Pencil, Trash2, Upload, X } from 'lucide-react'
import {
  activateTrainingProfile,
  cancelCustomTrain,
  deleteTrainingProfile,
  getCustomTrainStatus,
  renameTrainingProfile,
  startCustomTrainUpload,
} from '../../lib/api'
import type { CustomTrainStatus, TrainingProfile } from '../../types'

function formatBytesMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatElapsed(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec)) return '0s'
  const whole = Math.max(0, Math.floor(sec))
  if (whole < 60) return `${whole}s`
  const m = Math.floor(whole / 60)
  const s = whole % 60
  return `${m}m ${s}s`
}

function formatProfileOption(p: TrainingProfile): string {
  const parts = [p.name]
  if (p.dataset_file) parts.push(p.dataset_file)
  if (typeof p.unique_rows === 'number') parts.push(`${p.unique_rows.toLocaleString()} rows`)
  if (typeof p.best_f1 === 'number') parts.push(`F1 ${p.best_f1.toFixed(1)}%`)
  return parts.join(' — ')
}

export default function CustomTrainingPanel({
  activeDatasetFile,
  isCustomDataset,
  onModelChanged,
}: {
  activeDatasetFile?: string
  isCustomDataset?: boolean
  onModelChanged?: () => void
}) {
  const fileRef = useRef<HTMLInputElement | null>(null)
  const uploadAbortRef = useRef<AbortController | null>(null)
  const prevStatusRef = useRef<string>('idle')

  const [job, setJob] = useState<CustomTrainStatus | null>(null)
  const [newProfileName, setNewProfileName] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadName, setUploadName] = useState('')
  const [uploadLoaded, setUploadLoaded] = useState(0)
  const [uploadTotal, setUploadTotal] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<TrainingProfile | null>(null)
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [localMessage, setLocalMessage] = useState<string | null>(null)
  const [dismissedJobId, setDismissedJobId] = useState<string | null>(null)

  const syncStatus = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await getCustomTrainStatus(signal)
      const prev = prevStatusRef.current
      prevStatusRef.current = next.status
      setJob(next)
      if (prev === 'running' && next.status === 'completed') {
        onModelChanged?.()
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        // Ignore transient poll errors cleanly
      }
    }
  }, [onModelChanged])

  useEffect(() => {
    const controller = new AbortController()
    void syncStatus(controller.signal)
    return () => {
      controller.abort()
      uploadAbortRef.current?.abort()
    }
  }, [syncStatus])

  // Poll live subprocess progress only while a training job is actively running
  useEffect(() => {
    if (job?.status !== 'running') return
    const timer = window.setInterval(() => {
      void syncStatus()
    }, 750)
    return () => window.clearInterval(timer)
  }, [job?.status, syncStatus])

  const isRunning = job?.status === 'running'
  const busyAny = uploading || isRunning || switching || deleting || savingName
  const profiles = job?.profiles ?? [
    {
      id: 'default',
      name: 'Default',
      dataset_file: activeDatasetFile ?? 'Modified_SQL_Dataset.csv',
      is_default: true,
      unique_rows: null,
      train_size: null,
      test_size: null,
      best_f1: null,
      created_at: null,
    },
  ]
  const activeProfileId = job?.active_profile_id ?? (isCustomDataset ? '' : 'default')
  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? profiles[0]
  const customProfiles = profiles.filter((p) => !p.is_default)
  const isCustomActive = !activeProfile.is_default
  const editingProfile = editingProfileId
    ? customProfiles.find((p) => p.id === editingProfileId) ?? null
    : null

  useEffect(() => {
    if (!deleteTarget) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) setDeleteTarget(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteTarget, deleting])

  async function handleSelectProfile(nextId: string) {
    if (!nextId || nextId === activeProfileId || busyAny) return
    setSwitching(true)
    setDeleteTarget(null)
    setEditingProfileId(null)
    setLocalError(null)
    setLocalMessage(null)
    try {
      const next = await activateTrainingProfile(nextId)
      prevStatusRef.current = next.status
      setJob(next)
      const label = next.profiles.find((p) => p.id === next.active_profile_id)?.name ?? nextId
      setLocalMessage(
        next.active_profile_id === 'default'
          ? `Switched active models to "${label}". All saved custom datasets remain intact.`
          : `Switched active models to "${label}".`,
      )
      onModelChanged?.()
    } catch (err) {
      setLocalError((err as Error).message || 'Failed to switch training profile.')
    } finally {
      setSwitching(false)
    }
  }

  function startRename(target: TrainingProfile) {
    if (target.is_default) return
    setDeleteTarget(null)
    setRenameDraft(target.name)
    setEditingProfileId(target.id)
    setLocalError(null)
  }

  async function handleSaveRename() {
    if (!editingProfile) return
    const trimmed = renameDraft.trim()
    if (!trimmed) {
      setLocalError('Profile name cannot be empty.')
      return
    }
    setSavingName(true)
    setLocalError(null)
    setLocalMessage(null)
    try {
      const next = await renameTrainingProfile(editingProfile.id, trimmed)
      prevStatusRef.current = next.status
      setJob(next)
      setEditingProfileId(null)
      setLocalMessage(`Saved profile name as "${trimmed}".`)
    } catch (err) {
      setLocalError((err as Error).message || 'Failed to rename training profile.')
    } finally {
      setSavingName(false)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleteTarget.is_default) return
    const target = deleteTarget
    const wasActive = target.id === activeProfileId
    setDeleting(true)
    setLocalError(null)
    setLocalMessage(null)
    try {
      const next = await deleteTrainingProfile(target.id)
      prevStatusRef.current = next.status
      setJob(next)
      setDeleteTarget(null)
      if (editingProfileId === target.id) setEditingProfileId(null)
      setLocalMessage(
        wasActive
          ? `Deleted "${target.name}" and switched active models to Default.`
          : `Deleted "${target.name}". Your active profile was left unchanged.`,
      )
      if (wasActive) onModelChanged?.()
    } catch (err) {
      setLocalError((err as Error).message || 'Failed to delete training profile.')
    } finally {
      setDeleting(false)
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const chosenName = newProfileName.trim()
    setLocalError(null)
    setLocalMessage(null)
    setDeleteTarget(null)
    setEditingProfileId(null)
    setDismissedJobId(null)
    setUploading(true)
    setUploadName(file.name)
    setUploadLoaded(0)
    setUploadTotal(file.size)

    const controller = new AbortController()
    uploadAbortRef.current = controller
    try {
      const started = await startCustomTrainUpload(
        file,
        (loaded, total) => {
          setUploadLoaded(loaded)
          setUploadTotal(total)
        },
        controller.signal,
        chosenName || undefined,
      )
      setNewProfileName('')
      prevStatusRef.current = started.status
      setJob(started)
    } catch (err) {
      if (controller.signal.aborted || (err as Error).name === 'AbortError') {
        setLocalMessage('Upload cancelled. Active models were left unchanged.')
      } else {
        setLocalError((err as Error).message || 'Failed to upload custom dataset.')
      }
    } finally {
      uploadAbortRef.current = null
      setUploading(false)
    }
  }

  async function handleCancel() {
    if (uploading) {
      uploadAbortRef.current?.abort()
      return
    }
    if (!isRunning) return
    setCancelling(true)
    setLocalError(null)
    try {
      const next = await cancelCustomTrain()
      prevStatusRef.current = next.status
      setJob(next)
    } catch (err) {
      setLocalError((err as Error).message || 'Failed to cancel training.')
    } finally {
      setCancelling(false)
    }
  }

  const uploadPct = uploadTotal > 0 ? Math.min(100, Math.round((uploadLoaded / uploadTotal) * 100)) : 0
  const showJobOutcome =
    job &&
    !uploading &&
    job.job_id !== dismissedJobId &&
    (job.status === 'completed' || job.status === 'cancelled' || job.status === 'failed')

  return (
    <div className="panel space-y-3.5 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#f1f5f9]">
            Dataset &amp; Training Profiles
          </h3>
          <p className="mt-0.5 text-[12px] text-[#8b95a7]">
            Switching back to Default keeps all saved custom runs intact. Upload any labeled CSV (no size limit) to auto-clean, split 80/20, and train all 5 models.
          </p>
        </div>
        <span className="font-mono text-[11.5px] text-[#8b95a7]">
          {profiles.length} saved
          <span aria-hidden="true" className="mx-1.5 text-[#475569]">·</span>
          <span className={isCustomActive ? 'font-medium text-[#7dd3fc]' : 'text-[#6ee7b7]'}>
            {isCustomActive ? 'Custom active' : 'Default active'}
          </span>
        </span>
      </div>

      {/* Unified picker + rename/delete + new custom training controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex min-w-[240px] flex-1 items-center gap-2">
          <select
            aria-label="Active training profile"
            value={activeProfileId}
            disabled={busyAny}
            onChange={(e) => void handleSelectProfile(e.target.value)}
            className="h-9 w-full min-w-0 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-3 text-[12.5px] text-[#f1f5f9] outline-none transition focus:border-[rgba(96,165,250,0.55)] disabled:opacity-50"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {formatProfileOption(p)}
              </option>
            ))}
          </select>
          {switching && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#38bdf8]" />}
        </div>

        {isCustomActive && editingProfileId !== activeProfile.id && !isRunning && !uploading && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busyAny}
              onClick={() => startRename(activeProfile)}
              aria-label={`Rename profile ${activeProfile.name}`}
              title="Rename saved profile"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 text-[12px] text-[#cbd5e1] transition hover:text-[#f1f5f9] disabled:opacity-45"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Rename</span>
            </button>
            <button
              type="button"
              disabled={busyAny}
              onClick={() => setDeleteTarget(activeProfile)}
              aria-label={`Delete profile ${activeProfile.name}`}
              title="Delete saved profile"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[rgba(244,63,94,0.28)] bg-rose-500/[0.06] px-2.5 text-[12px] text-rose-200 transition hover:border-[rgba(244,63,94,0.5)] hover:bg-rose-500/[0.12] disabled:opacity-45"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Delete</span>
            </button>
          </div>
        )}

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <input
            type="text"
            value={newProfileName}
            disabled={uploading || isRunning}
            maxLength={80}
            onChange={(e) => setNewProfileName(e.target.value)}
            placeholder="Save name (optional)"
            aria-label="Custom training save name"
            className="h-9 min-w-[170px] flex-1 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-3 text-[12.5px] text-[#f1f5f9] placeholder:text-[#647084] outline-none transition focus:border-[rgba(96,165,250,0.55)] disabled:opacity-50 sm:w-44 sm:flex-none"
          />
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleFileSelect(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={busyAny}
            onClick={() => fileRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-md border border-[rgba(56,189,248,0.38)] bg-[#3b82f6]/15 px-3.5 text-[12.5px] font-semibold text-[#bae6fd] transition hover:bg-[#3b82f6]/25 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {(uploading || isRunning) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            <span>Train Custom CSV</span>
          </button>
        </div>
      </div>

      {/* Inline Save / Rename row */}
      {editingProfile && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-[rgba(56,189,248,0.2)] bg-[#0c1017] px-3 py-2">
          <label htmlFor="rename-profile-input" className="text-[12px] text-[#94a3b8]">
            Rename “{editingProfile.name}”:
          </label>
          <input
            id="rename-profile-input"
            type="text"
            value={renameDraft}
            maxLength={80}
            autoFocus
            onChange={(e) => setRenameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSaveRename()
              if (e.key === 'Escape') setEditingProfileId(null)
            }}
            className="h-8 min-w-[180px] flex-1 rounded border border-[rgba(148,163,184,0.22)] bg-[#111827] px-2.5 text-[12.5px] text-[#f1f5f9] outline-none focus:border-[rgba(96,165,250,0.6)]"
          />
          <button
            type="button"
            disabled={savingName}
            onClick={() => void handleSaveRename()}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-[#3b82f6] px-3 text-[12px] font-semibold text-white transition hover:bg-[#2563eb] disabled:opacity-50"
          >
            {savingName && <Loader2 className="h-3 w-3 animate-spin" />}
            <span>Save</span>
          </button>
          <button
            type="button"
            disabled={savingName}
            onClick={() => setEditingProfileId(null)}
            className="inline-flex h-8 items-center rounded border border-[rgba(148,163,184,0.2)] px-2.5 text-[12px] text-[#94a3b8] transition hover:text-[#f1f5f9]"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Always-visible saved custom datasets list (persists even when Default is active) */}
      {customProfiles.length > 0 && (
        <div className="overflow-hidden rounded-md border border-[rgba(148,163,184,0.14)] bg-[#0c1017]/80">
          <div className="flex items-center justify-between border-b border-[rgba(148,163,184,0.1)] px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.04em] text-[#8b95a7]">
            <span>Saved Custom Datasets ({customProfiles.length})</span>
            <span className="font-normal normal-case tracking-normal text-[#647084]">
              Kept safely when switching to Default
            </span>
          </div>
          <div className="divide-y divide-[rgba(148,163,184,0.08)]">
            {customProfiles.map((p) => {
              const isRowActive = p.id === activeProfileId
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="truncate font-semibold text-[#f1f5f9]">{p.name}</span>
                      {isRowActive && (
                        <span className="font-mono text-[10.5px] font-medium text-[#7dd3fc]">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px] text-[#8b95a7]">
                      <span className="truncate">{p.dataset_file}</span>
                      {typeof p.unique_rows === 'number' && (
                        <>
                          <span aria-hidden="true" className="text-[#334155]">·</span>
                          <span className="tabular-nums">{p.unique_rows.toLocaleString()} rows</span>
                        </>
                      )}
                      {typeof p.best_f1 === 'number' && (
                        <>
                          <span aria-hidden="true" className="text-[#334155]">·</span>
                          <span className="tabular-nums text-[#6ee7b7]">F1 {p.best_f1.toFixed(1)}%</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!isRowActive && (
                      <button
                        type="button"
                        disabled={busyAny}
                        onClick={() => void handleSelectProfile(p.id)}
                        className="inline-flex h-7 items-center rounded border border-[rgba(56,189,248,0.3)] bg-[#3b82f6]/10 px-2.5 text-[11.5px] font-medium text-[#bae6fd] transition hover:bg-[#3b82f6]/20 disabled:opacity-45"
                      >
                        Use
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyAny}
                      onClick={() => startRename(p)}
                      aria-label={`Rename ${p.name}`}
                      className="inline-flex h-7 items-center gap-1 rounded border border-[rgba(148,163,184,0.18)] px-2 text-[11.5px] text-[#cbd5e1] transition hover:text-[#f1f5f9] disabled:opacity-45"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Rename</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAny}
                      onClick={() => setDeleteTarget(p)}
                      aria-label={`Delete ${p.name}`}
                      className="inline-flex h-7 items-center gap-1 rounded border border-[rgba(244,63,94,0.28)] bg-rose-500/[0.06] px-2 text-[11.5px] text-rose-200 transition hover:border-[rgba(244,63,94,0.5)] hover:bg-rose-500/[0.14] disabled:opacity-45"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Live Upload Progress */}
      {uploading && (
        <div className="rounded-md border border-[rgba(56,189,248,0.22)] bg-[#0c1017] p-3">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#e2e8f0]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38bdf8]" />
              <span>Uploading {uploadName}…</span>
            </span>
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[11.5px] tabular-nums text-[#7dd3fc]">
                {formatBytesMb(uploadLoaded)} / {formatBytesMb(uploadTotal)} ({uploadPct}%)
              </span>
              <button
                type="button"
                onClick={() => void handleCancel()}
                className="inline-flex h-6 items-center gap-1 rounded border border-[rgba(244,63,94,0.4)] bg-rose-500/10 px-2 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/20"
              >
                <X className="h-3 w-3" />
                <span>Cancel</span>
              </button>
            </div>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-sm bg-slate-400/15"
            role="progressbar"
            aria-label="Upload progress"
            aria-valuenow={uploadPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-sm bg-[#3b82f6] transition-all duration-150"
              style={{ width: `${Math.max(2, uploadPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Live Subprocess Training Progress */}
      {isRunning && job && (
        <div className="rounded-md border border-[rgba(56,189,248,0.22)] bg-[#0c1017] p-3">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#e2e8f0]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38bdf8]" />
              <span>{job.stage || 'Training…'}</span>
              {job.profile_name && (
                <span className="font-mono text-[11px] font-normal text-[#8b95a7]">
                  · saving as “{job.profile_name}”
                </span>
              )}
            </span>
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[11.5px] tabular-nums text-[#7dd3fc]">
                {job.pct}% · {formatElapsed(job.elapsed_seconds)}
              </span>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => void handleCancel()}
                className="inline-flex h-6 items-center gap-1 rounded border border-[rgba(244,63,94,0.4)] bg-rose-500/10 px-2 text-[11px] font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                <X className="h-3 w-3" />
                <span>{cancelling ? 'Cancelling…' : 'Cancel'}</span>
              </button>
            </div>
          </div>

          <div
            className="h-2 w-full overflow-hidden rounded-sm bg-slate-400/15"
            role="progressbar"
            aria-label="Training progress"
            aria-valuenow={job.pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-sm bg-[#3b82f6] transition-all duration-300"
              style={{ width: `${Math.max(2, job.pct)}%` }}
            />
          </div>

          {job.detail && (
            <div className="mt-1.5 text-[11.5px] text-[#94a3b8]">{job.detail}</div>
          )}

          {job.stats && (
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-[rgba(148,163,184,0.08)] pt-2 font-mono text-[11px] tabular-nums text-[#8b95a7]">
              <span>{job.stats.raw_rows.toLocaleString()} raw</span>
              <span aria-hidden="true" className="text-[#334155]">·</span>
              <span className="text-[#e2e8f0]">{job.stats.unique_rows.toLocaleString()} unique</span>
              <span aria-hidden="true" className="text-[#334155]">·</span>
              <span>{job.stats.duplicates_removed.toLocaleString()} dupes removed</span>
              <span aria-hidden="true" className="text-[#334155]">·</span>
              <span>{job.stats.label_conflicts_dropped.toLocaleString()} conflicts</span>
              <span aria-hidden="true" className="text-[#334155]">·</span>
              <span className="text-[#6ee7b7]">
                {job.stats.train_size.toLocaleString()} train / {job.stats.test_size.toLocaleString()} test
              </span>
            </div>
          )}
        </div>
      )}

      {/* Outcome / Status messages */}
      {showJobOutcome && job && (
        <div
          role={job.status === 'failed' ? 'alert' : undefined}
          className={`flex items-start justify-between gap-2 rounded-md border px-3 py-2 text-[12px] ${
            job.status === 'completed'
              ? 'border-[rgba(16,185,129,0.28)] bg-emerald-500/[0.07] text-emerald-200'
              : job.status === 'cancelled'
                ? 'border-[rgba(245,158,11,0.28)] bg-amber-500/[0.08] text-amber-200'
                : 'border-[rgba(244,63,94,0.3)] bg-rose-500/10 text-rose-200'
          }`}
        >
          <span className="inline-flex flex-wrap items-center gap-2">
            {job.status === 'completed' ? (
              <Check className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{job.detail || job.error || job.stage}</span>
            {job.status === 'completed' && isCustomActive && editingProfileId !== activeProfile.id && (
              <button
                type="button"
                onClick={() => startRename(activeProfile)}
                className="font-medium text-[#7dd3fc] underline underline-offset-2 transition hover:text-[#bae6fd]"
              >
                Rename
              </button>
            )}
          </span>
          <button
            type="button"
            aria-label="Dismiss training status"
            onClick={() => setDismissedJobId(job.job_id)}
            className="shrink-0 opacity-70 transition hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {localMessage && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-[rgba(16,185,129,0.24)] bg-emerald-500/[0.06] px-3 py-2 text-[12px] text-emerald-200">
          <span className="inline-flex items-center gap-2">
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span>{localMessage}</span>
          </span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setLocalMessage(null)}
            className="shrink-0 opacity-70 transition hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {localError && (
        <div role="alert" className="flex items-center justify-between gap-2 rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-200">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{localError}</span>
          </span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setLocalError(null)}
            className="shrink-0 opacity-70 transition hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Confirmation modal for deleting a saved custom dataset */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
          onClick={() => {
            if (!deleting) setDeleteTarget(null)
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-profile-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-lg border border-[rgba(244,63,94,0.3)] bg-[#111827] p-5 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 text-rose-300">
                <Trash2 className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 id="delete-profile-dialog-title" className="text-[14px] font-semibold text-[#f1f5f9]">
                  Delete saved dataset “{deleteTarget.name}”?
                </h4>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#94a3b8]">
                  This permanently removes the saved models and metrics trained on{' '}
                  <span className="font-mono text-[#e2e8f0]">{deleteTarget.dataset_file}</span>.
                  {deleteTarget.id === activeProfileId
                    ? ' Because it is currently active, all 5 models will automatically switch back to Default.'
                    : ' Your currently active profile will not be affected.'}
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="inline-flex h-9 items-center rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-3.5 text-[12.5px] font-medium text-[#cbd5e1] transition hover:text-[#f1f5f9] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-rose-600 px-3.5 text-[12.5px] font-semibold text-white transition hover:bg-rose-500 disabled:opacity-50"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Confirm Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
