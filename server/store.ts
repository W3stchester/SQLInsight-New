import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { FeatureContribution } from './detection.ts'

export interface StoredEvent {
  id: number
  ts: string
  query: string
  normalized_query: string | null
  obfuscation_flags: string[]
  prediction: 0 | 1
  confidence: number
  verdict: 'Suspicious' | 'Normal'
  attack_type: string | null
  attack_type_method: string | null
  explanation: FeatureContribution[]
  latency_ms: number
  method: string | null
  path: string | null
  user_agent: string | null
  source: string | null
  log_line?: string | null
}

export interface EventFilter {
  limit?: number
  verdict?: string
  attack_type?: string
  min_risk?: number
  q?: string
  hours?: number
}

const RUNTIME_DIR = path.resolve(process.cwd(), 'runtime')
const DB_PATH = path.resolve(RUNTIME_DIR, 'sql-sniffer.db')

fs.mkdirSync(RUNTIME_DIR, { recursive: true })
const db = new DatabaseSync(DB_PATH)

db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    query TEXT NOT NULL,
    normalized_query TEXT,
    obfuscation_json TEXT NOT NULL DEFAULT '[]',
    prediction INTEGER NOT NULL,
    confidence REAL NOT NULL,
    verdict TEXT NOT NULL,
    attack_type TEXT,
    attack_type_method TEXT,
    explanation_json TEXT NOT NULL DEFAULT '[]',
    latency_ms REAL NOT NULL DEFAULT 0,
    method TEXT,
    path TEXT,
    user_agent TEXT,
    source TEXT,
    log_line TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);
  CREATE INDEX IF NOT EXISTS idx_events_pred ON events(prediction);
`)

interface RawEventRow {
  id: number
  ts: string
  query: string
  normalized_query: string | null
  obfuscation_json: string
  prediction: number
  confidence: number
  verdict: string
  attack_type: string | null
  attack_type_method: string | null
  explanation_json: string
  latency_ms: number
  method: string | null
  path: string | null
  user_agent: string | null
  source: string | null
  log_line: string | null
}

function nowUtcIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
}

function safeJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

function hydrate(row: RawEventRow): StoredEvent {
  return {
    id: row.id,
    ts: row.ts,
    query: row.query,
    normalized_query: row.normalized_query,
    obfuscation_flags: safeJsonArray<string>(row.obfuscation_json),
    prediction: row.prediction === 1 ? 1 : 0,
    confidence: row.confidence,
    verdict: row.verdict === 'Suspicious' ? 'Suspicious' : 'Normal',
    attack_type: row.attack_type,
    attack_type_method: row.attack_type_method,
    explanation: safeJsonArray<FeatureContribution>(row.explanation_json),
    latency_ms: row.latency_ms ?? 0,
    method: row.method,
    path: row.path,
    user_agent: row.user_agent,
    source: row.source,
    log_line: row.log_line,
  }
}

const insertStmt = db.prepare(`
  INSERT INTO events (
    ts, query, normalized_query, obfuscation_json,
    prediction, confidence, verdict, attack_type, attack_type_method,
    explanation_json, latency_ms, method, path, user_agent, source, log_line
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`)

export function insertEvent(event: Omit<StoredEvent, 'id' | 'ts'> & { ts?: string }): StoredEvent {
  const ts = event.ts ?? nowUtcIso()
  const info = insertStmt.run(
    ts,
    event.query,
    event.normalized_query ?? event.query,
    JSON.stringify(event.obfuscation_flags ?? []),
    event.prediction,
    event.confidence,
    event.verdict,
    event.attack_type,
    event.attack_type_method,
    JSON.stringify(event.explanation ?? []),
    event.latency_ms ?? 0,
    event.method,
    event.path,
    event.user_agent,
    event.source,
    event.log_line ?? null,
  )
  return {
    ...event,
    id: Number(info.lastInsertRowid),
    ts,
  }
}

export function recentEvents(filter: EventFilter = {}): StoredEvent[] {
  const clauses: string[] = []
  const params: (string | number)[] = []

  if (filter.verdict === 'Suspicious' || filter.verdict === 'Normal') {
    clauses.push('verdict = ?')
    params.push(filter.verdict)
  }
  if (filter.attack_type && filter.attack_type !== 'all') {
    clauses.push('attack_type = ?')
    params.push(filter.attack_type)
  }
  if (typeof filter.min_risk === 'number' && Number.isFinite(filter.min_risk) && filter.min_risk > 0) {
    clauses.push('confidence >= ?')
    params.push(Math.max(0, Math.min(1, filter.min_risk / 100)))
  }
  if (filter.q && filter.q.trim()) {
    clauses.push('(LOWER(query) LIKE ? OR LOWER(COALESCE(attack_type, \'\')) LIKE ?)')
    const term = `%${filter.q.trim().toLowerCase()}%`
    params.push(term, term)
  }
  if (typeof filter.hours === 'number' && Number.isFinite(filter.hours) && filter.hours > 0) {
    const sinceIso = new Date(Date.now() - filter.hours * 3600 * 1000)
      .toISOString()
      .replace(/\.\d{3}Z$/, 'Z')
    clauses.push('ts >= ?')
    params.push(sinceIso)
  }

  const safeLimit = Math.max(1, Math.min(500, Math.floor(filter.limit ?? 50) || 50))
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const sql = `SELECT * FROM events ${where} ORDER BY id DESC LIMIT ?`
  const rows = db.prepare(sql).all(...params, safeLimit) as unknown as RawEventRow[]
  return rows.map(hydrate)
}

export function clearEvents(): number {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM events').get() as { cnt: number }
  const count = Number(row?.cnt ?? 0)
  db.exec("DELETE FROM events; DELETE FROM sqlite_sequence WHERE name = 'events';")
  return count
}

export function getStats() {
  const rows = db
    .prepare('SELECT ts, prediction, attack_type FROM events')
    .all() as unknown as { ts: string; prediction: number; attack_type: string | null }[]

  const total = rows.length
  let attacks = 0
  let attacks24h = 0

  const since24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z')

  const buckets = new Map<string, { attacks: number; normal: number }>()
  const typeCounts = new Map<string, number>()

  for (const e of rows) {
    if (e.prediction === 1) {
      attacks++
      if (e.ts >= since24hIso) attacks24h++
      const atkType = e.attack_type || 'Generic / Obfuscated'
      typeCounts.set(atkType, (typeCounts.get(atkType) ?? 0) + 1)
    }

    if (e.ts >= since24hIso) {
      const b = e.ts.slice(0, 13)
      const prev = buckets.get(b) ?? { attacks: 0, normal: 0 }
      if (e.prediction === 1) prev.attacks++
      else prev.normal++
      buckets.set(b, prev)
    }
  }

  const normal = total - attacks
  const nowHour = new Date()
  nowHour.setUTCMinutes(0, 0, 0)

  const timeseries = []
  for (let i = 23; i >= 0; i--) {
    const dt = new Date(nowHour.getTime() - i * 3600 * 1000)
    const b = dt.toISOString().slice(0, 13)
    const counts = buckets.get(b) ?? { attacks: 0, normal: 0 }
    timeseries.push({
      bucket: `${b}:00Z`,
      hour: `${b.slice(-2)}:00`,
      attacks: counts.attacks,
      normal: counts.normal,
    })
  }

  const by_type = Array.from(typeCounts.entries())
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count)

  return {
    totals: {
      requests: total,
      attacks,
      normal,
      attack_rate: total ? Number(((100 * attacks) / total).toFixed(1)) : 0.0,
    },
    last_24h: { attacks: attacks24h },
    timeseries,
    by_type,
  }
}

export function eventsToCsv(list: StoredEvent[]): string {
  const esc = (v: unknown): string => {
    const s = v == null ? '' : String(v)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const header = [
    'id',
    'ts',
    'verdict',
    'risk_pct',
    'attack_type',
    'attack_type_method',
    'source',
    'method',
    'path',
    'latency_ms',
    'obfuscation_flags',
    'top_features',
    'query',
  ].join(',')

  const lines = list.map((e) =>
    [
      e.id,
      e.ts,
      e.verdict,
      (e.confidence * 100).toFixed(2),
      e.attack_type ?? '',
      e.attack_type_method ?? '',
      e.source ?? '',
      e.method ?? '',
      e.path ?? '',
      e.latency_ms,
      e.obfuscation_flags.join('|'),
      e.explanation.map((c) => `${c.label}:${c.contribution}`).join('|'),
      e.query,
    ]
      .map(esc)
      .join(','),
  )
  return [header, ...lines].join('\n')
}
