// Small formatting helpers used across the dashboard.

export const DEFAULT_TIMEZONE = 'Asia/Tehran'

export const TIMEZONE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'Asia/Tehran', label: 'Tehran' },
  { value: 'UTC', label: 'UTC' },
]

export function isAllowedTimeZone(tz: string | null | undefined): tz is 'Asia/Tehran' | 'UTC' {
  return tz === 'Asia/Tehran' || tz === 'UTC'
}

export function getTimeZoneDisplayName(timeZone: string = DEFAULT_TIMEZONE): string {
  return timeZone === 'UTC' ? 'UTC' : 'Tehran'
}

/** Real wall-clock timestamp formatted in the chosen timezone (Asia/Tehran or UTC). */
export function formatTimestamp(iso: string, timeZone: string = DEFAULT_TIMEZONE, includeDate = true): string {
  const safeTz = isAllowedTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(d)
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
    const hh = get('hour') === '24' ? '00' : get('hour')
    const time = `${hh}:${get('minute')}:${get('second')}`
    return includeDate ? `${get('year')}-${get('month')}-${get('day')} ${time}` : time
  } catch {
    return d.toISOString().replace('T', ' ').slice(0, 19)
  }
}

/** ISO-8601 timestamp string with explicit offset (+03:30 for Tehran, Z for UTC). */
export function formatIsoInTimeZone(isoOrDate: string | Date, timeZone: string = DEFAULT_TIMEZONE): string {
  const safeTz = isAllowedTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate
  if (Number.isNaN(d.getTime())) return String(isoOrDate)
  if (safeTz === 'UTC') {
    return d.toISOString().replace(/\.\d{3}Z$/, 'Z')
  }
  const base = formatTimestamp(d.toISOString(), 'Asia/Tehran', true).replace(' ', 'T')
  return `${base}+03:30`
}

/** Short HH:mm bucket label in the selected timezone for timeline charts. */
export function formatHourInTimeZone(iso: string, timeZone: string = DEFAULT_TIMEZONE): string {
  const safeTz = isAllowedTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d)
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
    const hh = get('hour') === '24' ? '00' : get('hour')
    return `${hh}:${get('minute')}`
  } catch {
    return iso.slice(11, 16)
  }
}

/** Absolute, timezone-aware timestamp for tooltips and details. */
export function absoluteTime(iso: string, timeZone: string = DEFAULT_TIMEZONE): string {
  const safeTz = isAllowedTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${formatTimestamp(iso, safeTz, true)} (${getTimeZoneDisplayName(safeTz)})`
}

/** Compact number formatting, e.g. 117346 -> "117.3K". */
export function compactNumber(n: number): string {
  return new Intl.NumberFormat(undefined, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(n)
}

export function thousands(n: number): string {
  return new Intl.NumberFormat().format(n)
}

/** Truncate a payload string for display, keeping it readable. */
export function truncate(s: string, max = 64): string {
  if (s.length <= max) return s
  return s.slice(0, max - 1) + '…'
}

export function clamp(n: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, n))
}

const MODEL_DISPLAY_NAMES: Record<string, string> = {
  logistic_regression: 'Logistic Regression',
  complement_nb: 'Complement Naive Bayes',
  random_forest: 'Random Forest',
  xgboost: 'XGBoost',
  regex_baseline: 'Regex Baseline',
}

const MODEL_SHORT_NAMES: Record<string, string> = {
  logistic_regression: 'LogReg',
  complement_nb: 'CNB',
  random_forest: 'RF',
  xgboost: 'XGBoost',
  regex_baseline: 'Regex',
}

/** Human-readable full name for a recorded event model_id (returns null if unrecorded). */
export function formatModelName(modelId: string | null | undefined): string | null {
  const key = (modelId ?? '').trim()
  if (!key) return null
  return MODEL_DISPLAY_NAMES[key] ?? key
}

/** Compact label for table columns showing each event's own recorded model. */
export function formatModelShortName(modelId: string | null | undefined): string {
  const key = (modelId ?? '').trim()
  if (!key) return '—'
  return MODEL_SHORT_NAMES[key] ?? key
}

/** Formatted threshold badge text (e.g. "t=0.50") or null when missing on legacy rows. */
export function formatThreshold(threshold: number | null | undefined): string | null {
  if (typeof threshold !== 'number' || !Number.isFinite(threshold)) return null
  return `t=${threshold.toFixed(2)}`
}

/** Accurate XAI method label matching the model that produced the event. */
export function getExplanationMethodLabel(
  modelId: string | null | undefined,
  source?: string | null,
): string {
  switch ((modelId ?? '').trim()) {
    case 'logistic_regression':
      return 'XAI - coef × x'
    case 'xgboost':
      return source === 'scanner' ? 'XAI - TreeSHAP' : 'XAI - Feature Importance'
    case 'random_forest':
      return 'XAI - Feature Importance'
    case 'regex_baseline':
      return 'Matched Rules'
    default:
      return 'XAI'
  }
}
