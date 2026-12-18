import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

export interface FeatureContribution {
  feature: string
  label: string
  kind: 'token' | 'bigram' | 'char-ngram' | 'feature' | string
  weight: number
  value: number
  contribution: number
}

export interface DetectionResult {
  query: string
  normalized_query: string
  obfuscation_flags: string[]
  prediction: 0 | 1
  confidence: number
  verdict: 'Suspicious' | 'Normal'
  attack_type: string | null
  attack_type_method: 'post-detection-rule-tag' | null
  explanation: FeatureContribution[]
  latency_ms: number
}

const DETECT_SCRIPT = path.resolve(process.cwd(), 'ml/detect.py')
const WEIGHTS_PATH = path.resolve(process.cwd(), 'ml/artifacts/model_weights.json')

interface PendingRequest {
  resolve: (res: unknown) => void
  reject: (err: Error) => void
  timer: NodeJS.Timeout
}

let worker: ChildProcessWithoutNullStreams | null = null
let workerReady = false
let startPromise: Promise<void> | null = null
let nextReqId = 1
const pending = new Map<number, PendingRequest>()

function failAllPending(reason: string) {
  for (const [id, req] of pending.entries()) {
    clearTimeout(req.timer)
    req.reject(new Error(reason))
    pending.delete(id)
  }
}

function ensureWorker(): Promise<void> {
  if (worker && workerReady) return Promise.resolve()
  if (startPromise) return startPromise

  startPromise = new Promise<void>((resolve, reject) => {
    const proc = spawn('python3', ['-u', DETECT_SCRIPT, '--serve'], {
      cwd: process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    worker = proc
    workerReady = false

    let settled = false
    const readyTimer = setTimeout(() => {
      if (!settled) {
        settled = true
        startPromise = null
        reject(new Error('Python ML worker startup timed out'))
      }
    }, 10000)

    const rl = readline.createInterface({ input: proc.stdout })

    rl.on('line', (line) => {
      const trimmed = line.trim()
      if (!trimmed) return
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(trimmed) as Record<string, unknown>
      } catch {
        return
      }

      if (msg.ready === true && !settled) {
        settled = true
        clearTimeout(readyTimer)
        workerReady = true
        startPromise = null
        console.log('[ml] Python 3.11 ML worker ready (ml/detect.py)')
        resolve()
        return
      }

      const id = typeof msg.id === 'number' ? msg.id : null
      if (id === null) return
      const req = pending.get(id)
      if (!req) return
      pending.delete(id)
      clearTimeout(req.timer)

      if (typeof msg.error === 'string') {
        req.reject(new Error(msg.error))
      } else if (msg.results) {
        req.resolve(msg.results)
      } else if (msg.result) {
        req.resolve(msg.result)
      } else {
        req.reject(new Error('Invalid response from Python ML worker'))
      }
    })

    proc.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString().trim()
      if (text) console.error(`[ml-python] ${text}`)
    })

    proc.on('error', (err) => {
      clearTimeout(readyTimer)
      worker = null
      workerReady = false
      startPromise = null
      failAllPending(`Python ML worker error: ${err.message}`)
      if (!settled) {
        settled = true
        reject(err)
      }
    })

    proc.on('exit', (code, signal) => {
      clearTimeout(readyTimer)
      rl.close()
      worker = null
      workerReady = false
      startPromise = null
      failAllPending(`Python ML worker exited (code=${code}, signal=${signal})`)
      if (!settled) {
        settled = true
        reject(new Error(`Python ML worker exited during startup (code=${code})`))
      }
    })
  })

  return startPromise
}

export async function initDetector(): Promise<boolean> {
  try {
    await ensureWorker()
    return true
  } catch (err) {
    console.error('[ml] Failed to start Python ML worker:', (err as Error).message)
    return false
  }
}

export function modelLoaded(): boolean {
  return workerReady || (fs.existsSync(DETECT_SCRIPT) && fs.existsSync(WEIGHTS_PATH))
}

export async function detect(queryInput: string | null | undefined): Promise<DetectionResult> {
  const query = queryInput == null ? '' : String(queryInput)
  await ensureWorker()
  if (!worker || !worker.stdin.writable) {
    throw new Error('Python ML worker stdin is not writable')
  }

  const id = nextReqId++
  return new Promise<DetectionResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error('Python ML inference timed out'))
    }, 5000)

    pending.set(id, {
      resolve: (val) => resolve(val as DetectionResult),
      reject,
      timer,
    })
    worker!.stdin.write(`${JSON.stringify({ id, query })}\n`)
  })
}

export async function detectBatch(queries: string[]): Promise<DetectionResult[]> {
  if (queries.length === 0) return []
  await ensureWorker()
  if (!worker || !worker.stdin.writable) {
    throw new Error('Python ML worker stdin is not writable')
  }

  const id = nextReqId++
  return new Promise<DetectionResult[]>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error('Python ML batch inference timed out'))
    }, 15000)

    pending.set(id, {
      resolve: (val) => resolve(val as DetectionResult[]),
      reject,
      timer,
    })
    worker!.stdin.write(`${JSON.stringify({ id, queries })}\n`)
  })
}
