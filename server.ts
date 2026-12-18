import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import express, { type Request, type Response } from 'express'
import { createServer as createViteServer } from 'vite'
import { detect, detectBatch, initDetector, modelLoaded } from './server/detection.ts'
import {
  appendAccessLogLine,
  getMonitorStatus,
  parseAccessLogLine,
  startMonitor,
  stopMonitor,
} from './server/logMonitor.ts'
import {
  clearEvents,
  eventsToCsv,
  getStats,
  insertEvent,
  recentEvents,
  type EventFilter,
} from './server/store.ts'

const VERSION = '1.0.0'
const PORT = Number(process.env.PORT || '3000') || 3000
const HOST = process.env.HOST || '0.0.0.0'
const ROOT_DIR = process.cwd()
const METRICS_PATH = path.resolve(ROOT_DIR, 'ml/artifacts/metrics.json')
const FRONTEND_DIST = path.resolve(ROOT_DIR, 'frontend/dist')
const DEFAULT_UA = 'SQL-Sniffer-Client'

function readMetrics(): Record<string, unknown> | null {
  if (!fs.existsSync(METRICS_PATH)) return null
  try {
    return JSON.parse(fs.readFileSync(METRICS_PATH, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

function formatAccessLogLine(method: string, reqPath: string, query: string, userAgent: string): string {
  const ts = new Date().toUTCString().replace('GMT', '+0000')
  return `[${ts}] "${method} ${reqPath}?q=${encodeURIComponent(query)} HTTP/1.1" 200 512 "-" "${userAgent}"`
}

function parseCsvQueries(csvText: string, maxRows = 300): string[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length === 0) return []

  const parseLine = (line: string): string[] => {
    const out: string[] = []
    let cur = ''
    let inQuotes = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"'
          i++
        } else {
          inQuotes = !inQuotes
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur)
        cur = ''
      } else {
        cur += ch
      }
    }
    out.push(cur)
    return out
  }

  const firstCols = parseLine(lines[0]).map((c) => c.trim().toLowerCase())
  const headerIdx = firstCols.findIndex((c) => c === 'query' || c === 'payload' || c === 'input')
  const startRow = headerIdx !== -1 ? 1 : 0
  const colIdx = headerIdx !== -1 ? headerIdx : 0

  const queries: string[] = []
  for (let i = startRow; i < lines.length && queries.length < maxRows; i++) {
    const cols = parseLine(lines[i])
    const q = (cols[colIdx] ?? '').trim()
    if (q) queries.push(q)
  }
  return queries
}

function readEventFilter(query: Request['query']): EventFilter {
  const limitRaw = Number(query.limit ?? 50)
  const minRiskRaw = query.min_risk !== undefined ? Number(query.min_risk) : undefined
  const hoursRaw = query.hours !== undefined ? Number(query.hours) : undefined
  return {
    limit: Number.isFinite(limitRaw) ? limitRaw : 50,
    verdict: typeof query.verdict === 'string' ? query.verdict : undefined,
    attack_type: typeof query.attack_type === 'string' ? query.attack_type : undefined,
    min_risk: minRiskRaw !== undefined && Number.isFinite(minRiskRaw) ? minRiskRaw : undefined,
    q: typeof query.q === 'string' ? query.q : undefined,
    hours: hoursRaw !== undefined && Number.isFinite(hoursRaw) ? hoursRaw : undefined,
  }
}

async function startServer() {
  await initDetector()

  const app = express()
  app.set('trust proxy', true)
  app.use(express.json({ limit: '4mb' }))

  // ---- REST API endpoints ----

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      version: VERSION,
      model_loaded: modelLoaded(),
      storage: 'sqlite',
      monitor_running: getMonitorStatus().running,
    })
  })

  app.get('/api/model', (_req: Request, res: Response) => {
    const metrics = readMetrics()
    if (!metrics) {
      res.status(404).json({ error: 'metrics not found' })
      return
    }
    res.json(metrics)
  })

  app.post('/api/scan', async (req: Request, res: Response) => {
    const data = (req.body ?? {}) as Record<string, unknown>
    const query = typeof data.query === 'string' ? data.query.trim() : ''
    if (!query) {
      res.status(400).json({ error: "missing 'query'" })
      return
    }

    const source = typeof data.source === 'string' && data.source ? data.source : 'scanner'
    const method = (typeof data.method === 'string' && data.method ? data.method : 'GET').toUpperCase()
    const userAgent =
      (typeof data.user_agent === 'string' && data.user_agent) ||
      req.get('user-agent') ||
      DEFAULT_UA
    const reqPath = typeof data.path === 'string' && data.path ? data.path : '/search'

    const result = await detect(query)
    const logLine = formatAccessLogLine(method, reqPath, query, userAgent)
    const saved = insertEvent({
      ...result,
      method,
      path: reqPath,
      user_agent: userAgent,
      source,
      log_line: logLine,
    })

    // Only append to default access log when monitor isn't actively tailing it to avoid double-counting
    if (!getMonitorStatus().running) {
      appendAccessLogLine(logLine)
    }

    res.json(saved)
  })

  // Simple single-upload CSV batch scan (max 300 rows per upload)
  app.post('/api/scan/batch', async (req: Request, res: Response) => {
    const data = (req.body ?? {}) as Record<string, unknown>
    const csvText = typeof data.csv === 'string' ? data.csv : ''
    if (!csvText.trim()) {
      res.status(400).json({ error: "missing 'csv' content" })
      return
    }

    const queries = parseCsvQueries(csvText, 300)
    if (queries.length === 0) {
      res.status(400).json({ error: 'no valid queries found in CSV' })
      return
    }

    const t0 = Date.now()
    const results = await detectBatch(queries)
    const saved = results.map((r) =>
      insertEvent({
        ...r,
        method: 'CSV',
        path: '/batch',
        user_agent: DEFAULT_UA,
        source: 'csv-batch',
        log_line: null,
      }),
    )

    const attacks = saved.filter((e) => e.prediction === 1).length
    const normal = saved.length - attacks
    const avgLatency =
      saved.reduce((acc, e) => acc + (e.latency_ms ?? 0), 0) / Math.max(1, saved.length)

    res.json({
      total: saved.length,
      attacks,
      normal,
      attack_rate: saved.length ? Number(((100 * attacks) / saved.length).toFixed(1)) : 0,
      avg_latency_ms: Number(avgLatency.toFixed(3)),
      elapsed_ms: Date.now() - t0,
      results: saved,
    })
  })

  // Simple access log monitor controls
  app.get('/api/monitor/status', (_req: Request, res: Response) => {
    res.json(getMonitorStatus())
  })

  app.post('/api/monitor/start', (req: Request, res: Response) => {
    const logPath = typeof req.body?.log_path === 'string' ? req.body.log_path : undefined
    res.json(startMonitor(logPath))
  })

  app.post('/api/monitor/stop', (_req: Request, res: Response) => {
    res.json(stopMonitor())
  })

  // Parse and analyze pasted web-server access log lines directly
  app.post('/api/monitor/analyze', async (req: Request, res: Response) => {
    const text = typeof req.body?.lines === 'string' ? req.body.lines : ''
    const rawLines: string[] = text.split(/\r?\n/).filter((l: string) => l.trim().length > 0).slice(0, 100)
    type ParsedItem = { line: string; parsed: NonNullable<ReturnType<typeof parseAccessLogLine>> }
    const parsedItems: ParsedItem[] = []
    for (const line of rawLines) {
      const parsed = parseAccessLogLine(line)
      if (parsed) parsedItems.push({ line, parsed })
    }

    if (parsedItems.length === 0) {
      res.status(400).json({ error: 'No valid Apache/Nginx log lines with query strings found' })
      return
    }

    const results = await detectBatch(parsedItems.map((i: ParsedItem) => i.parsed.query))
    const saved = results.map((r, idx) =>
      insertEvent({
        ...r,
        method: parsedItems[idx].parsed.method,
        path: parsedItems[idx].parsed.path,
        user_agent: parsedItems[idx].parsed.userAgent,
        source: 'log-import',
        log_line: parsedItems[idx].line.trim(),
      }),
    )

    res.json({
      processed: saved.length,
      attacks: saved.filter((e) => e.prediction === 1).length,
      results: saved,
    })
  })

  app.post('/api/reset', (_req: Request, res: Response) => {
    const cleared = clearEvents()
    res.json({ status: 'ok', cleared })
  })

  app.get('/api/events', (req: Request, res: Response) => {
    const filter = readEventFilter(req.query)
    res.json({ events: recentEvents(filter) })
  })

  app.get('/api/events/export', (req: Request, res: Response) => {
    const format = req.query.format === 'csv' ? 'csv' : 'json'
    const filter = readEventFilter({ ...req.query, limit: '500' })
    const list = recentEvents(filter)

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', 'attachment; filename="sql-sniffer-events.csv"')
      res.send(eventsToCsv(list))
      return
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="sql-sniffer-events.json"')
    res.send(JSON.stringify({ exported_at: new Date().toISOString(), count: list.length, events: list }, null, 2))
  })

  app.get('/api/stats', (_req: Request, res: Response) => {
    const data = getStats() as Record<string, unknown>
    const metrics = readMetrics()
    if (metrics && typeof metrics.headline === 'object' && metrics.headline !== null) {
      data.model = metrics.headline
    }
    res.json(data)
  })

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'not found' })
  })

  // ---- Frontend serving (Vite middleware in dev, static dist in prod) ----
  const isProd = process.env.NODE_ENV === 'production'
  if (!isProd) {
    const vite = await createViteServer({
      configFile: path.resolve(ROOT_DIR, 'frontend/vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    app.use(express.static(FRONTEND_DIST))
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(FRONTEND_DIST, 'index.html'))
    })
  }

  app.listen(PORT, HOST, () => {
    console.log(`SQL-Sniffer v${VERSION} | model_loaded=${modelLoaded()} | storage=sqlite`)
    console.log(`Dashboard: http://${HOST}:${PORT}`)
  })
}

void startServer()
