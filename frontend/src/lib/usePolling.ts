import { useCallback, useEffect, useRef, useState } from 'react'

export interface PollingState<T> {
  data: T | null
  error: string | null
  /** True once at least one successful fetch has completed. */
  ready: boolean
  /** True while a request is currently in flight. */
  loading: boolean
  refresh: () => void
}

/**
 * Polls an async fetcher on an interval.
 * - Immediately refetches when `key` (e.g. active filter) changes.
 * - Aborts any previous in-flight request and ignores stale responses so rows never flicker.
 */
export function usePolling<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  intervalMs = 4000,
  key: string | number = '',
): PollingState<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [loading, setLoading] = useState(false)
  const [nonce, setNonce] = useState(0)

  const fetcherRef = useRef(fetcher)
  fetcherRef.current = fetcher
  const reqIdRef = useRef(0)

  const refresh = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    let activeController: AbortController | null = null
    let cancelled = false

    const run = async () => {
      // Cancel any older request before starting a newer one
      activeController?.abort()
      const controller = new AbortController()
      activeController = controller
      const reqId = ++reqIdRef.current
      setLoading(true)

      try {
        const result = await fetcherRef.current(controller.signal)
        if (cancelled || controller.signal.aborted || reqId !== reqIdRef.current) return
        setData(result)
        setError(null)
        setReady(true)
      } catch (err) {
        if (cancelled || controller.signal.aborted || (err as Error).name === 'AbortError') return
        if (reqId === reqIdRef.current) {
          setError((err as Error).message || 'Request failed')
        }
      } finally {
        if (!cancelled && reqId === reqIdRef.current) {
          setLoading(false)
        }
      }
    }

    void run()
    const id = intervalMs > 0 ? window.setInterval(() => void run(), intervalMs) : null
    return () => {
      cancelled = true
      activeController?.abort()
      if (id !== null) window.clearInterval(id)
    }
  }, [intervalMs, key, nonce])

  return { data, error, ready, loading, refresh }
}
