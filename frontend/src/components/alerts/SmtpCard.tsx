import { useEffect, useState, type RefObject } from 'react'
import { AlertCircle, Check, Loader2, Lock, Mail, Plus, X } from 'lucide-react'
import { saveAlertSmtp, sendTestAlert } from '../../lib/api'
import type { AlertSettings } from '../../types'
import { Card } from '../ui'
import {
  CARD_FOOTER_CLS, INPUT_CLS, isValidEmail, LABEL_CLS,
  PRIMARY_BTN_CLS, SECONDARY_BTN_CLS, ToggleSwitch,
} from './shared'

export default function SmtpCard({
  settings,
  recipients,
  onRecipientsChange,
  onSettingsUpdated,
  onTestSent,
  cardRef,
  hostInputRef,
  highlighted,
}: {
  settings: AlertSettings
  recipients: string[]
  onRecipientsChange: (next: string[]) => void
  onSettingsUpdated: (next: AlertSettings) => void
  onTestSent: () => Promise<void>
  cardRef: RefObject<HTMLDivElement | null>
  hostInputRef: RefObject<HTMLInputElement | null>
  highlighted: boolean
}) {
  const [smtpEnabled, setSmtpEnabled] = useState(settings.smtp_enabled)
  const [smtpHost, setSmtpHost] = useState(settings.smtp_host || 'smtp.gmail.com')
  const [smtpPort, setSmtpPort] = useState(String(settings.smtp_port || 587))
  const [smtpEncryption, setSmtpEncryption] = useState(settings.smtp_encryption || 'STARTTLS')
  const [smtpUsername, setSmtpUsername] = useState(settings.smtp_username || '')
  const [smtpPassword, setSmtpPassword] = useState('')
  const [senderEmail, setSenderEmail] = useState(settings.sender_email || '')
  const [newRecipient, setNewRecipient] = useState('')
  const [smtpSaving, setSmtpSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [smtpMsg, setSmtpMsg] = useState<string | null>(null)
  const [smtpErr, setSmtpErr] = useState<string | null>(null)

  useEffect(() => {
    setSmtpEnabled(settings.smtp_enabled)
    setSmtpHost(settings.smtp_host || 'smtp.gmail.com')
    setSmtpPort(String(settings.smtp_port || 587))
    setSmtpEncryption(settings.smtp_encryption || 'STARTTLS')
    setSmtpUsername(settings.smtp_username || '')
    setSenderEmail(settings.sender_email || '')
    setSmtpPassword('')
  }, [settings])

  function addRecipient() {
    const email = newRecipient.trim()
    if (!email) return
    if (!isValidEmail(email)) {
      setSmtpErr(`Invalid email address: "${email}"`)
      return
    }
    if (recipients.some((r) => r.toLowerCase() === email.toLowerCase())) {
      setNewRecipient('')
      return
    }
    onRecipientsChange([...recipients, email])
    setNewRecipient('')
    setSmtpErr(null)
  }

  function removeRecipient(email: string) {
    onRecipientsChange(recipients.filter((r) => r !== email))
  }

  async function handleSaveSmtp() {
    setSmtpSaving(true)
    setSmtpMsg(null)
    setSmtpErr(null)
    const portNum = Number(smtpPort)
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      setSmtpErr('Port must be a number between 1 and 65535.')
      setSmtpSaving(false)
      return
    }
    const pendingEmail = newRecipient.trim()
    const nextRecipients = [...recipients]
    if (pendingEmail && isValidEmail(pendingEmail)) {
      if (!nextRecipients.some((r) => r.toLowerCase() === pendingEmail.toLowerCase())) {
        nextRecipients.push(pendingEmail)
      }
      setNewRecipient('')
    }

    try {
      const updated = await saveAlertSmtp({
        smtp_enabled: smtpEnabled,
        smtp_host: smtpHost.trim(),
        smtp_port: portNum,
        smtp_encryption: smtpEncryption,
        smtp_username: smtpUsername.trim(),
        smtp_password: smtpPassword || undefined,
        sender_email: senderEmail.trim(),
        recipients: nextRecipients,
      })
      onSettingsUpdated(updated)
      setSmtpMsg('Email (SMTP) settings saved (password encrypted at rest).')
    } catch (err) {
      setSmtpErr((err as Error).message)
    } finally {
      setSmtpSaving(false)
    }
  }

  async function handleSendTest() {
    setTesting(true)
    setSmtpMsg(null)
    setSmtpErr(null)
    try {
      const res = await sendTestAlert()
      setSmtpMsg(`Test email sent to ${res.recipients.join(', ')}.`)
    } catch (err) {
      setSmtpErr((err as Error).message)
    } finally {
      setTesting(false)
      await onTestSent()
    }
  }

  const parsedPort = Number(smtpPort)
  const validPort = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535
  const pendingEmail = newRecipient.trim()
  const effectiveRecipients =
    pendingEmail && isValidEmail(pendingEmail) && !recipients.some((r) => r.toLowerCase() === pendingEmail.toLowerCase())
      ? [...recipients, pendingEmail]
      : recipients
  const hasRequiredAuth = !smtpUsername.trim() || settings.password_set || smtpPassword.length > 0
  const canEnableSmtp = Boolean(
    smtpHost.trim() && validPort && isValidEmail(senderEmail) && effectiveRecipients.length > 0 && hasRequiredAuth,
  )
  const savedRecipients = settings.recipients ?? []
  const recipientsChanged =
    effectiveRecipients.length !== savedRecipients.length ||
    effectiveRecipients.some((r, i) => r !== savedRecipients[i])
  const isDirty = Boolean(
    smtpEnabled !== settings.smtp_enabled ||
    smtpHost.trim() !== (settings.smtp_host || '').trim() ||
    smtpPort.trim() !== String(settings.smtp_port || 587) ||
    smtpEncryption !== (settings.smtp_encryption || 'STARTTLS') ||
    smtpUsername.trim() !== (settings.smtp_username || '').trim() ||
    smtpPassword.length > 0 ||
    senderEmail.trim() !== (settings.sender_email || '').trim() ||
    recipientsChanged,
  )

  return (
    <div
      ref={cardRef}
      className={`flex h-full flex-col rounded-lg transition-shadow duration-300 ${highlighted ? 'ring-2 ring-[#3b82f6]/60' : ''}`}
    >
      <Card className="flex h-full flex-col">
        <div className="flex flex-1 flex-col p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[rgba(148,163,184,0.16)] bg-[#141923] text-[#cbd5e1]">
                <Mail className="h-[18px] w-[18px]" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#f1f5f9]">
                  Email (SMTP)
                </h2>
                <p className="truncate text-[12px] text-[#8b95a7]">
                  {smtpEnabled ? 'Enabled' : 'Disabled'} - {recipients.length} recipient{recipients.length === 1 ? '' : 's'} - {settings.password_set ? (settings.password_encrypted ? 'Password encrypted' : 'Password saved') : 'Password not set'}
                </p>
              </div>
            </div>
            <ToggleSwitch
              checked={smtpEnabled}
              onChange={setSmtpEnabled}
              disabled={!canEnableSmtp && !smtpEnabled}
              label="Enable Email (SMTP)"
            />
          </div>

          {settings.password_decrypt_error && (
            <div className="mt-3 flex items-start gap-2 rounded-md border border-[rgba(244,63,94,0.3)] bg-rose-500/10 px-3 py-2 text-[12px] text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Saved SMTP password could not be decrypted with the current secret key. Please re-enter and save it.</span>
            </div>
          )}

          <div className="mt-4 flex flex-1 flex-col gap-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <label htmlFor="smtp-host" className={LABEL_CLS}>SMTP hostname</label>
                <input
                  ref={hostInputRef}
                  id="smtp-host"
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="smtp.gmail.com"
                  className={INPUT_CLS}
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="smtp-port" className={LABEL_CLS}>Port</label>
                <input
                  id="smtp-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={smtpPort}
                  onChange={(e) => setSmtpPort(e.target.value)}
                  placeholder="587"
                  className={`${INPUT_CLS} font-mono tabular-nums`}
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="smtp-enc" className={LABEL_CLS}>Encryption</label>
                <select
                  id="smtp-enc"
                  value={smtpEncryption}
                  onChange={(e) => setSmtpEncryption(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="STARTTLS">STARTTLS</option>
                  <option value="SSL/TLS">SSL/TLS</option>
                  <option value="None">None</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="smtp-user" className={LABEL_CLS}>SMTP username</label>
                <input
                  id="smtp-user"
                  autoComplete="off"
                  value={smtpUsername}
                  onChange={(e) => setSmtpUsername(e.target.value)}
                  placeholder="alerts@example.com"
                  className={INPUT_CLS}
                />
              </div>
              <div>
                <label htmlFor="smtp-pass" className={LABEL_CLS}>
                  <span className="inline-flex items-center gap-1.5">
                    <span>App password</span>
                    {settings.password_set && settings.password_encrypted && (
                      <span className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-emerald-400">
                        <Lock className="h-3 w-3" />Fernet
                      </span>
                    )}
                  </span>
                </label>
                <input
                  id="smtp-pass"
                  type="password"
                  autoComplete="new-password"
                  value={smtpPassword}
                  onChange={(e) => setSmtpPassword(e.target.value)}
                  placeholder={settings.password_set ? 'Encrypted - leave blank to keep' : 'Enter app password'}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div>
              <label htmlFor="smtp-sender" className={LABEL_CLS}>Sender email</label>
              <input
                id="smtp-sender"
                type="email"
                value={senderEmail}
                onChange={(e) => setSenderEmail(e.target.value)}
                placeholder="alerts@example.com"
                className={INPUT_CLS}
              />
            </div>

            <div>
              <label htmlFor="smtp-recipient" className={LABEL_CLS}>Recipient emails</label>
              <div className="flex gap-2">
                <input
                  id="smtp-recipient"
                  type="email"
                  value={newRecipient}
                  onChange={(e) => setNewRecipient(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addRecipient()
                    }
                  }}
                  placeholder="security@example.com"
                  className={INPUT_CLS}
                />
                <button
                  type="button"
                  onClick={addRecipient}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.22)] bg-[#141923] px-3.5 text-[12.5px] font-medium text-[#cbd5e1] transition hover:border-[rgba(148,163,184,0.4)] hover:text-[#f1f5f9]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {recipients.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {recipients.map((email) => (
                    <span
                      key={email}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[rgba(148,163,184,0.2)] bg-[#0c1017] px-2.5 py-1 font-mono text-[11.5px] text-[#cbd5e1]"
                    >
                      {email}
                      <button
                        type="button"
                        aria-label={`Remove ${email}`}
                        onClick={() => removeRecipient(email)}
                        className="text-[#647084] transition hover:text-rose-300"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className={CARD_FOOTER_CLS}>
          <div className="min-w-0 flex-1">
            {smtpMsg && (
              <div className="flex items-center gap-2 text-[12px] text-emerald-300">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{smtpMsg}</span>
              </div>
            )}
            {smtpErr && (
              <div role="alert" className="flex items-center gap-2 text-[12px] text-rose-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{smtpErr}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={smtpSaving || !isDirty}
              onClick={() => void handleSaveSmtp()}
              className={PRIMARY_BTN_CLS}
            >
              {smtpSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Save email</span>
            </button>
            <button
              type="button"
              disabled={testing || recipients.length === 0 || !senderEmail.trim()}
              onClick={() => void handleSendTest()}
              className={SECONDARY_BTN_CLS}
            >
              {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Send test</span>
            </button>
          </div>
        </div>
      </Card>
    </div>
  )
}
