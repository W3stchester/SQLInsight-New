const lastSent = new Map<string, number>()

export function alertsEnabled(): boolean {
  const raw = (process.env.ALERTS_ENABLED || 'false').toLowerCase()
  return raw === '1' || raw === 'true' || raw === 'yes'
}

function coolingDown(): boolean {
  const cooldownSec = Number(process.env.ALERT_COOLDOWN_SECONDS || '60') || 60
  const key = 'global'
  const nowSec = Date.now() / 1000
  const prev = lastSent.get(key) ?? 0
  if (nowSec - prev < cooldownSec) return true
  lastSent.set(key, nowSec)
  return false
}

export function sendAlert(event: {
  ts?: string
  attack_type: string | null
  query: string
}): boolean {
  if (!alertsEnabled()) return false
  const smtpUser = process.env.SMTP_USER || ''
  const smtpPass = (process.env.SMTP_PASSWORD || '').replace(/\s+/g, '')
  const alertTo = process.env.ALERT_TO || smtpUser
  if (!smtpUser || !smtpPass || !alertTo) {
    return false
  }
  if (coolingDown()) return false

  console.info(
    `[alerts] SQL injection alert (${event.attack_type || 'Unknown'}) -> ${alertTo}`,
  )
  return true
}
