// Shared CSV parsing, column detection, and confusion-matrix helpers
// reused across Batch Scan (Query Scan tab) and External Dataset Testing (Model Lab tab).
import type { ConfusionSummary } from '../types'

export const CSV_QUERY_HEADERS = ['query', 'payload', 'input', 'sentence']
export const CSV_LABEL_HEADERS = ['label', 'is_attack', 'class', 'target', 'ground_truth', 'y']
export const READ_SLICE_BYTES = 4 * 1024 * 1024 // 4 MB chunks to keep UI responsive

export interface ParsedCsv {
  queries: string[]
  labels: string[] | null
  hasLabelCol: boolean
  columnLabel: string
  error: string | null
}

/** Stream-parse RFC 4180 CSV in 4 MB slices, extracting query and optional label columns. */
export async function parseAndValidateCsvFile(
  file: File,
  options: { maxRows?: number; requireLabel?: boolean } = {},
): Promise<ParsedCsv> {
  const { maxRows, requireLabel = false } = options
  const queries: string[] = []
  let labels: string[] | null = null
  let row: string[] = []
  let field = ''
  let inQuotes = false
  let headerChecked = false
  let hasHeader = false
  let headerName = ''
  let colIdx = 0
  let labelIdx = -1
  let columnLabel = 'first column (no header)'
  let rowNum = 0
  let sawCR = false

  const handleRow = (cells: string[]): string | null => {
    if (!cells.some((c) => c.trim().length > 0)) return null
    rowNum++
    if (!headerChecked) {
      headerChecked = true
      const lower = cells.map((c) => c.trim().toLowerCase())
      const found = lower.findIndex((c) => CSV_QUERY_HEADERS.includes(c))
      if (found >= 0) {
        hasHeader = true
        colIdx = found
        headerName = cells[found].trim()
        const foundLbl = lower.findIndex((c) => CSV_LABEL_HEADERS.includes(c))
        if (foundLbl >= 0) {
          labelIdx = foundLbl
          labels = []
          columnLabel = `columns "${headerName}" + "${cells[foundLbl].trim()}"`
        } else {
          if (requireLabel) {
            return `CSV must include a binary label column (${CSV_LABEL_HEADERS.join(', ')}).`
          }
          columnLabel = `column "${headerName}"`
        }
        return null
      }
      if (requireLabel) {
        return `CSV must include a header with a binary label column (${CSV_LABEL_HEADERS.join(', ')}).`
      }
    }
    const value = (cells[colIdx] ?? '').trim()
    if (!value) return null
    if (typeof maxRows === 'number' && queries.length >= maxRows) {
      return `CSV exceeds the limit of ${maxRows.toLocaleString()} rows. Please split the file.`
    }
    queries.push(value)
    if (labels !== null && labelIdx >= 0) {
      labels.push((cells[labelIdx] ?? '').trim())
    }
    return null
  }

  for (let offset = 0; offset < file.size; offset += READ_SLICE_BYTES) {
    let chunk = await file.slice(offset, Math.min(offset + READ_SLICE_BYTES, file.size)).text()
    if (offset === 0) chunk = chunk.replace(/^\uFEFF/, '')

    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i]
      if (sawCR) {
        sawCR = false
        if (ch === '\n') continue
      }
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < chunk.length && chunk[i + 1] === '"') {
            field += '"'
            i++
          } else {
            inQuotes = false
          }
        } else {
          field += ch
        }
      } else if (ch === '"') {
        if (field.trim().length > 0) {
          return {
            queries: [],
            labels: null,
            hasLabelCol: false,
            columnLabel,
            error: `Malformed quote on row ${rowNum + 1}. Wrap the whole field in double quotes.`,
          }
        }
        inQuotes = true
      } else if (ch === ',') {
        row.push(field)
        field = ''
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r') sawCR = true
        row.push(field)
        field = ''
        const err = handleRow(row)
        row = []
        if (err) return { queries: [], labels: null, hasLabelCol: false, columnLabel, error: err }
      } else {
        field += ch
      }
    }
    if (offset + READ_SLICE_BYTES < file.size) {
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    }
  }

  if (inQuotes) {
    return {
      queries: [],
      labels: null,
      hasLabelCol: false,
      columnLabel,
      error: `Unclosed quote detected starting at row ${rowNum + 1}.`,
    }
  }
  row.push(field)
  const finalErr = handleRow(row)
  if (finalErr) return { queries: [], labels: null, hasLabelCol: false, columnLabel, error: finalErr }

  if (!headerChecked) {
    return { queries: [], labels: null, hasLabelCol: false, columnLabel: '', error: 'The selected CSV file is empty.' }
  }
  if (hasHeader && queries.length === 0) {
    return {
      queries: [],
      labels: null,
      hasLabelCol: false,
      columnLabel,
      error: `Header "${headerName}" found, but there are no query rows below it.`,
    }
  }
  if (queries.length === 0) {
    return {
      queries: [],
      labels: null,
      hasLabelCol: false,
      columnLabel,
      error: `No non-empty queries found in ${columnLabel}.`,
    }
  }
  return { queries, labels, hasLabelCol: labelIdx >= 0, columnLabel, error: null }
}

/** Serialize a slice of queries (and optional labels) as RFC 4180 CSV text. */
export function toCsvChunk(queries: string[], labels?: string[] | null): string {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`
  if (labels && labels.length === queries.length) {
    const lines = queries.map((q, i) => `${esc(q)},${esc(labels[i] ?? '')}`)
    return ['query,label', ...lines].join('\n')
  }
  return ['query', ...queries.map(esc)].join('\n')
}

/** Compute confusion-matrix percentages from raw TP/TN/FP/FN counts. */
export function computeConfusionSummary(tp: number, tn: number, fp: number, fn: number): ConfusionSummary | null {
  const labeled = tp + tn + fp + fn
  if (labeled === 0) return null
  const pctOrNull = (num: number, den: number) => (den > 0 ? Number(((100 * num) / den).toFixed(2)) : null)
  return {
    labeled_count: labeled,
    tp,
    tn,
    fp,
    fn,
    accuracy: pctOrNull(tp + tn, labeled),
    precision: pctOrNull(tp, tp + fp),
    recall: pctOrNull(tp, tp + fn),
    f1: pctOrNull(2 * tp, 2 * tp + fp + fn),
    fpr: pctOrNull(fp, fp + tn),
  }
}
