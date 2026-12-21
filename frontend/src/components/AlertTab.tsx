import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle } from 'lucide-react'
import { clearAlertHistory, getAlertHistory, getAlertSettings } from '../lib/api'
import type { AlertLogItem, AlertSettings } from '../types'
import { Card, ConfirmModal } from './ui'
import AlertHistoryCard from './alerts/AlertHistoryCard'
import NotificationsCard from './alerts/NotificationsCard'
import SmtpCard from './alerts/SmtpCard'
import {
  clearAlertTabCache,
  DEFAULT_ALERT_SETTINGS,
  getCachedAlertHistory,
  getCachedAlertSettings,
  setCachedAlertHistory,
  setCachedAlertSettings,
} from './alerts/shared'

export { clearAlertTabCache }

export default function AlertTab() {
  const smtpCardRef = useRef<HTMLDivElement | null>(null)
  const smtpHostRef = useRef<HTMLInputElement | null>(null)

  const [settings, setSettings] = useState<AlertSettings>(() => getCachedAlertSettings() ?? DEFAULT_ALERT_SETTINGS)
  const [recipients, setRecipients] = useState<string[]>(() => (getCachedAlertSettings() ?? DEFAULT_ALERT_SETTINGS).recipients || [])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [highlightSmtp, setHighlightSmtp] = useState(false)

  const cachedHist = getCachedAlertHistory()
  const [history, setHistory] = useState<AlertLogItem[]>(() => (cachedHist?.status === 'all' ? cachedHist.items : []))
  const [historyTotal, setHistoryTotal] = useState(() => (cachedHist?.status === 'all' ? cachedHist.total : 0))
  const [historyPage, setHistoryPage] = useState(() => (cachedHist?.status === 'all' ? cachedHist.page : 1))
  const [historyPageSize, setHistoryPageSize] = useState(() => (cachedHist?.status === 'all' ? cachedHist.pageSize : 10))
  const [historyTotalPages, setHistoryTotalPages] = useState(() => (cachedHist?.status === 'all' ? cachedHist.totalPages : 1))
  const [historyStatus, setHistoryStatus] = useState('all')
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyErr, setHistoryErr] = useState<string | null>(null)
  const [clearHistoryOpen, setClearHistoryOpen] = useState(false)
  const [clearHistoryBusy, setClearHistoryBusy] = useState(false)
  const [clearHistoryErr, setClearHistoryErr] = useState<string | null>(null)

  const applySettings = useCallback((next: AlertSettings) => {
    setCachedAlertSettings(next)
    setSettings(next)
    setRecipients(next.recipients || [])
  }, [])

  const refreshSettings = useCallback(async () => {
    try {
      applySettings(await getAlertSettings())
    } catch {
      // Ignore background refresh errors
    }
  }, [applySettings])

  const loadHistory = useCallback(async (statusFilter: string, page = 1, pageSize = 10) => {
    setHistoryLoading(true)
    setHistoryErr(null)
    try {
      const res = await getAlertHistory({ page, page_size: pageSize, status: statusFilter })
      const resolvedPage = res.page ?? page
      const resolvedSize = res.page_size ?? pageSize
      const resolvedTotalPages = res.total_pages ?? 1
      setCachedAlertHistory({
        items: res.items,
        total: res.total,
        page: resolvedPage,
        pageSize: resolvedSize,
        totalPages: resolvedTotalPages,
        status: statusFilter,
      })
      setHistory(res.items)
      setHistoryTotal(res.total)
      setHistoryPage(resolvedPage)
      setHistoryPageSize(resolvedSize)
      setHistoryTotalPages(resolvedTotalPages)
    } catch (err) {
      setHistoryErr((err as Error).message)
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    getAlertSettings(controller.signal)
      .then(applySettings)
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') setLoadError((err as Error).message)
      })
    return () => controller.abort()
  }, [applySettings])

  useEffect(() => {
    void loadHistory(historyStatus, historyPage, historyPageSize)
  }, [historyStatus, historyPage, historyPageSize, loadHistory])

  function focusSmtpCard() {
    smtpCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setHighlightSmtp(true)
    window.setTimeout(() => smtpHostRef.current?.focus(), 200)
    window.setTimeout(() => setHighlightSmtp(false), 1600)
  }

  async function handleConfirmClearHistory() {
    setClearHistoryBusy(true)
    setClearHistoryErr(null)
    try {
      await clearAlertHistory()
      setCachedAlertHistory({
        items: [],
        total: 0,
        page: 1,
        pageSize: historyPageSize,
        totalPages: 1,
        status: historyStatus,
      })
      setHistory([])
      setHistoryTotal(0)
      setHistoryPage(1)
      setHistoryTotalPages(1)
      setClearHistoryOpen(false)
    } catch (err) {
      setClearHistoryErr((err as Error).message)
    } finally {
      setClearHistoryBusy(false)
    }
  }

  if (loadError) {
    return (
      <Card className="p-6">
        <div className="flex items-center gap-2 text-[13px] text-rose-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      </Card>
    )
  }

  return (
    <section id="alert" className="space-y-5">
      <div>
        <h1 className="text-[20px] font-bold tracking-[-0.025em] text-[#f1f5f9]">
          Email Alerts
        </h1>
        <p className="mt-1 text-[13px] text-[#8b95a7]">
          Configure encrypted SMTP credentials, anti-spam cooldown or digest mode, and review email delivery logs.
        </p>
      </div>

      <div className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-2">
        <NotificationsCard
          settings={settings}
          recipients={recipients}
          onSettingsUpdated={applySettings}
          onDigestFlushed={async () => {
            await refreshSettings()
            await loadHistory(historyStatus, 1, historyPageSize)
          }}
          onFocusSmtp={focusSmtpCard}
        />

        <SmtpCard
          settings={settings}
          recipients={recipients}
          onRecipientsChange={setRecipients}
          onSettingsUpdated={applySettings}
          onTestSent={() => loadHistory(historyStatus, 1, historyPageSize)}
          cardRef={smtpCardRef}
          hostInputRef={smtpHostRef}
          highlighted={highlightSmtp}
        />
      </div>

      <AlertHistoryCard
        items={history}
        total={historyTotal}
        page={historyPage}
        pageSize={historyPageSize}
        totalPages={historyTotalPages}
        status={historyStatus}
        loading={historyLoading}
        error={historyErr}
        onStatusChange={(next) => {
          setHistoryStatus(next)
          setHistoryPage(1)
        }}
        onPageChange={setHistoryPage}
        onPageSizeChange={(next) => {
          setHistoryPageSize(next)
          setHistoryPage(1)
        }}
        onRefresh={() => void loadHistory(historyStatus, historyPage, historyPageSize)}
        onRequestClear={() => {
          setClearHistoryErr(null)
          setClearHistoryOpen(true)
        }}
      />

      <ConfirmModal
        open={clearHistoryOpen}
        title="Clear alert delivery history?"
        description="This permanently deletes all recorded email delivery logs from SQLite."
        items={[
          `All ${historyTotal.toLocaleString()} delivery log entr${historyTotal === 1 ? 'y' : 'ies'} (sent, failed, and suppressed)`,
          'Your SMTP configuration and notification rules will remain intact',
        ]}
        confirmLabel="Clear history"
        busy={clearHistoryBusy}
        error={clearHistoryErr}
        onConfirm={() => void handleConfirmClearHistory()}
        onCancel={() => {
          setClearHistoryOpen(false)
          setClearHistoryErr(null)
        }}
      />
    </section>
  )
}
