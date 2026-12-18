import fs from 'node:fs'
import path from 'node:path'
import { detect } from './detection.ts'
import { insertEvent } from './store.ts'

const LOGS_DIR = path.resolve(process.cwd(), 'logs')
export const DEFAULT_LOG_PATH = path.resolve(LOGS_DIR, 'access.log')

export interface MonitorStatus {
  running: boolean
  log_path: string
  lines_processed: number
  threats_found: number
  last_error: string | null
  started_at: string | null
}

let timer: NodeJS.Timeout | null = null
let activePath = DEFAULT_LOG_PATH
let fileOffset = 0
let partialLine = ''
let running = false
let linesProcessed = 0
let threatsFound = 0
let lastError: string | null = null
let startedAt: string | null = null
let busy = false

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}

/** Extract method, path, user-agent, and first query parameter value from an Apache/Nginx log line. */
export function parseAccessLogLine(line: string): {
  query: string
  method: string
  path: string
  userAgent: string
} | null {
  const trimmed = line.trim()
  if (!trimmed) return null

  const reqMatch = trimmed.match(/"(GET|POST|PUT|DELETE|PATCH|HEAD)\s+([^\s"]+)\s+HTTP\/[\d.]+"/i)
  if (!reqMatch) {
    // Allow plain raw query lines when users paste a simplified log snippet
    return null
  }
  const method = reqMatch[1].toUpperCase()
  const rawTarget = reqMatch[2]
  const qIndex = rawTarget.indexOf('?')
  if (qIndex === -1) return null

  const reqPath = rawTarget.slice(0, qIndex) || '/'
  const qs = rawTarget.slice(qIndex + 1)
  const firstParam = qs.split('&')[0] ?? ''
  const eqIndex = firstParam.indexOf('=')
  const rawValue = eqIndex === -1 ? firstParam : firstParam.slice(eqIndex + 1)
  const query = safeDecode(rawValue).trim()
  if (!query) return null

  const uaMatch = trimmed.match(/"([^"]*)"\s*$/)
  const userAgent = uaMatch ? uaMatch[1] : 'AccessLogMonitor'
  return { query, method, path: reqPath, userAgent }
}

export function appendAccessLogLine(logLine: string): void {
  try {
    fs.mkdirSync(LOGS_DIR, { recursive: true })
    fs.appendFileSync(DEFAULT_LOG_PATH, `${logLine}\n`, 'utf8')
  } catch {
    // Non-fatal: logging must never crash API scan responses
  }
}

function resolveSafeLogPath(requested?: string): string {
  const target = (requested ?? '').trim()
  if (!target) return DEFAULT_LOG_PATH
  return path.isAbsolute(target) ? path.resolve(target) : path.resolve(process.cwd(), target)
}

async function pollOnce(): Promise<void> {
  if (!running || busy) return
  busy = true
  try {
    if (!fs.existsSync(activePath)) return
    const stat = fs.statSync(activePath)
    if (stat.size < fileOffset) {
      // File rotated or truncated
      fileOffset = 0
      partialLine = ''
    }
    if (stat.size === fileOffset) return

    const bytesToRead = stat.size - fileOffset
    const buf = Buffer.alloc(bytesToRead)
    const fd = fs.openSync(activePath, 'r')
    try {
      fs.readSync(fd, buf, 0, bytesToRead, fileOffset)
    } finally {
      fs.closeSync(fd)
    }
    fileOffset = stat.size

    const chunk = partialLine + buf.toString('utf8')
    const lines = chunk.split(/\r?\n/)
    partialLine = lines.pop() ?? ''

    for (const line of lines) {
      const parsed = parseAccessLogLine(line)
      if (!parsed) continue
      const res = await detect(parsed.query)
      insertEvent({
        ...res,
        method: parsed.method,
        path: parsed.path,
        user_agent: parsed.userAgent,
        source: 'log-monitor',
        log_line: line.trim(),
      })
      linesProcessed++
      if (res.prediction === 1) threatsFound++
    }
    lastError = null
  } catch (err) {
    lastError = (err as Error).message
  } finally {
    busy = false
  }
}

export function startMonitor(requestedPath?: string): MonitorStatus {
  stopMonitor()
  activePath = resolveSafeLogPath(requestedPath)

  // Ensure default logs/access.log exists so beginners can start immediately
  if (activePath === DEFAULT_LOG_PATH) {
    fs.mkdirSync(LOGS_DIR, { recursive: true })
    if (!fs.existsSync(DEFAULT_LOG_PATH)) {
      fs.writeFileSync(DEFAULT_LOG_PATH, '', 'utf8')
    }
  }

  if (!fs.existsSync(activePath)) {
    lastError = `File not found: ${activePath}`
    return getMonitorStatus()
  }

  fileOffset = fs.statSync(activePath).size
  partialLine = ''
  linesProcessed = 0
  threatsFound = 0
  lastError = null
  startedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  running = true
  timer = setInterval(() => void pollOnce(), 1500)
  return getMonitorStatus()
}

export function stopMonitor(): MonitorStatus {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  running = false
  return getMonitorStatus()
}

export function getMonitorStatus(): MonitorStatus {
  return {
    running,
    log_path: path.relative(process.cwd(), activePath) || activePath,
    lines_processed: linesProcessed,
    threats_found: threatsFound,
    last_error: lastError,
    started_at: startedAt,
  }
}
