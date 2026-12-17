import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import express, { type Request, type Response } from 'express'
import { createServer as createViteServer } from 'vite'
import { alertsEnabled, sendAlert } from './server/alerts.ts'
import { detect, initDetector, modelLoaded } from './server/detection.ts'
import { geolocate } from './server/geoip.ts'
import { clearEvents, getStats, insertEvent, recentEvents } from './server/store.ts'

const VERSION = '1.0.0'
const PORT = Number(process.env.PORT || '3000') || 3000
const HOST = process.env.HOST || '0.0.0.0'
const ROOT_DIR = process.cwd()
const METRICS_PATH = path.resolve(ROOT_DIR, 'ml/artifacts/metrics.json')
const FRONTEND_DIST = path.resolve(ROOT_DIR, 'frontend/dist')
const DEFAULT_UA = 'SQLInsight-Client'

function readMetrics(): Record<string, unknown> | null {
  if (!fs.existsSync(METRICS_PATH)) return null
  try {
    return JSON.parse(fs.readFileSync(METRICS_PATH, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

function formatApacheLogLine(ip: string, method: string, reqPath: string, query: string, userAgent: string): string {
  const ts = new Date().toUTCString().replace('GMT', '+0000')
  return `${ip} - - [${ts}] "${method} ${reqPath}?q=${encodeURIComponent(query)} HTTP/1.1" 200 512 "-" "${userAgent}"`
}

function extractClientIp(req: Request, bodyIp?: unknown): string {
  if (typeof bodyIp === 'string' && bodyIp.trim()) return bodyIp.trim()
  const fwd = req.headers['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim()
  }
  const remote = req.socket.remoteAddress || '127.0.0.1'
  return remote.startsWith('::ffff:') ? remote.slice(7) : remote
}

async function startServer() {
  await initDetector()

  const app = express()
  app.set('trust proxy', true)
  app.use(express.json())

  // ---- REST API endpoints ----

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      version: VERSION,
      model_loaded: modelLoaded(),
      alerts_enabled: alertsEnabled(),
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

    const sourceIp = extractClientIp(req, data.source_ip)
    const source = typeof data.source === 'string' && data.source ? data.source : 'scanner'
    const method = (typeof data.method === 'string' && data.method ? data.method : 'GET').toUpperCase()
    const userAgent =
      (typeof data.user_agent === 'string' && data.user_agent) ||
      req.get('user-agent') ||
      DEFAULT_UA
    const reqPath = typeof data.path === 'string' && data.path ? data.path : '/search'

    const result = await detect(query)
    const geo = await geolocate(sourceIp)
    const logLine = formatApacheLogLine(sourceIp, method, reqPath, query, userAgent)

    let alerted: 0 | 1 = 0
    if (result.prediction === 1) {
      if (sendAlert({ source_ip: sourceIp, attack_type: result.attack_type, query })) {
        alerted = 1
      }
    }

    const saved = insertEvent({
      ...result,
      source_ip: sourceIp,
      method,
      path: reqPath,
      user_agent: userAgent,
      source,
      log_line: logLine,
      ...geo,
      alerted,
    })

    res.json(saved)
  })

  app.post('/api/reset', (_req: Request, res: Response) => {
    const cleared = clearEvents()
    res.json({ status: 'ok', cleared })
  })

  app.get('/api/events', (req: Request, res: Response) => {
    const limitRaw = Number(req.query.limit ?? 50)
    const limit = Math.min(Number.isFinite(limitRaw) ? limitRaw : 50, 500)
    const verdict = typeof req.query.verdict === 'string' ? req.query.verdict : undefined
    res.json({ events: recentEvents(limit, verdict) })
  })

  app.get('/api/stats', (_req: Request, res: Response) => {
    const data = getStats() as Record<string, unknown>
    const metrics = readMetrics()
    if (metrics && typeof metrics.headline === 'object' && metrics.headline !== null) {
      data.model = {
        ...(metrics.headline as Record<string, unknown>),
        generalisation: metrics.experiment_2_unseen ?? {},
      }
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
    console.log(`SQLInsight v${VERSION} | model_loaded=${modelLoaded()} alerts=${alertsEnabled()}`)
    console.log(`Dashboard: http://${HOST}:${PORT}`)
  })
}

void startServer()
