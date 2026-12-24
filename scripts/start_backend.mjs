/**
 * Cross-platform backend launcher for SQL-Sniffer (`npm run dev` / `npm start`).
 *
 * Behavior:
 *   1. If a Python virtual environment (`venv/` or `.venv/`) already exists,
 *      activate it (set VIRTUAL_ENV + prepend its bin/Scripts directory to PATH)
 *      and launch `backend.server` directly.
 *   2. If no venv exists yet, create `venv/`, activate it, install packages
 *      from `requirements.txt`, and launch `backend.server`.
 *   3. In minimal containers without `ensurepip` (where system packages are
 *      already preinstalled), log a note and fall back to system Python.
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const IS_WIN = process.platform === 'win32'
const REQ_FILE = path.join(ROOT_DIR, 'requirements.txt')
const FORWARD_ARGS = process.argv.slice(2)

function venvPaths(venvDir) {
  const binDir = path.join(venvDir, IS_WIN ? 'Scripts' : 'bin')
  const pythonBin = path.join(binDir, IS_WIN ? 'python.exe' : 'python')
  return { venvDir, binDir, pythonBin }
}

function findExistingVenv() {
  for (const name of ['venv', '.venv']) {
    const info = venvPaths(path.join(ROOT_DIR, name))
    if (fs.existsSync(info.pythonBin)) return info
  }
  return null
}

function findSystemPython() {
  const candidates = IS_WIN
    ? [
        { cmd: 'py', args: ['-3'] },
        { cmd: 'python', args: [] },
        { cmd: 'python3', args: [] },
      ]
    : [
        { cmd: 'python3', args: [] },
        { cmd: 'python', args: [] },
      ]

  for (const c of candidates) {
    const check = spawnSync(c.cmd, [...c.args, '--version'], { stdio: 'ignore' })
    if (check.status === 0) return c
  }
  console.error('[SQL-Sniffer] Python 3 was not found on PATH. Install Python 3.10+ and retry.')
  process.exit(1)
}

function canCreateVenvWithPip(sysPy) {
  const check = spawnSync(
    sysPy.cmd,
    [...sysPy.args, '-c', 'import venv, ensurepip'],
    { stdio: 'ignore' },
  )
  return check.status === 0
}

function buildActivatedEnv(info) {
  const pathKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'path') || 'PATH'
  const sep = path.delimiter
  const currentPath = process.env[pathKey] || ''
  return {
    ...process.env,
    VIRTUAL_ENV: info.venvDir,
    [pathKey]: `${info.binDir}${sep}${currentPath}`,
  }
}

function runOrExit(cmd, args, env, label) {
  const res = spawnSync(cmd, args, { cwd: ROOT_DIR, env, stdio: 'inherit' })
  if (res.status !== 0) {
    console.error(`[SQL-Sniffer] ${label} failed (exit code ${res.status ?? 1}).`)
    process.exit(res.status ?? 1)
  }
}

function ensurePythonAndEnv() {
  const existing = findExistingVenv()
  if (existing) {
    const rel = path.relative(ROOT_DIR, existing.venvDir)
    console.log(`[SQL-Sniffer] Activating existing virtual environment (${rel})...`)
    return { python: existing.pythonBin, baseArgs: [], env: buildActivatedEnv(existing) }
  }

  const sysPy = findSystemPython()
  if (!canCreateVenvWithPip(sysPy)) {
    console.log(
      '[SQL-Sniffer] Note: Python `ensurepip` is unavailable in this environment; skipping venv creation and using system Python.',
    )
    return { python: sysPy.cmd, baseArgs: sysPy.args, env: { ...process.env } }
  }

  const target = venvPaths(path.join(ROOT_DIR, 'venv'))
  console.log('[SQL-Sniffer] Creating Python virtual environment at venv/...')
  runOrExit(sysPy.cmd, [...sysPy.args, '-m', 'venv', target.venvDir], process.env, 'Creating venv')

  const env = buildActivatedEnv(target)
  console.log('[SQL-Sniffer] Virtual environment activated. Installing dependencies from requirements.txt...')
  runOrExit(target.pythonBin, ['-m', 'pip', 'install', '--upgrade', 'pip'], env, 'Upgrading pip')
  runOrExit(target.pythonBin, ['-m', 'pip', 'install', '-r', REQ_FILE], env, 'Installing requirements.txt')

  return { python: target.pythonBin, baseArgs: [], env }
}

const { python, baseArgs, env } = ensurePythonAndEnv()
console.log('[SQL-Sniffer] Starting backend server...')

const child = spawn(python, [...baseArgs, '-m', 'backend.server', ...FORWARD_ARGS], {
  cwd: ROOT_DIR,
  env,
  stdio: 'inherit',
})

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal)
  })
}

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  process.exit(code ?? 0)
})
