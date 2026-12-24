import { useEffect, useRef, useState } from 'react'

export interface EventStreamState {
  connected: boolean
}

/**
 * Subscribes to `/api/events/stream` (SSE) and triggers `onUpdate` whenever
 * backend events are created, reviewed, or cleared.
 * - Coalesces bursts (e.g. batch CSV or log monitor) via trailing debounce.
 * - Immediately resyncs via `onUpdate` after automatic reconnection.
 */
export function useEventStream(
  onUpdate: () => void,
  { url = '/api/events/stream', debounceMs = 120, enabled = true, onModelUpdate }: {
    url?: string
    debounceMs?: number
    enabled?: boolean
    onModelUpdate?: () => void
  } = {},
): EventStreamState {
  const [connected, setConnected] = useState(false)
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate
  const onModelUpdateRef = useRef(onModelUpdate)
  onModelUpdateRef.current = onModelUpdate

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') {
      setConnected(false)
      return
    }

    let timer: number | null = null
    let hasConnectedOnce = false
    const scheduleUpdate = () => {
      if (timer !== null) return
      timer = window.setTimeout(() => {
        timer = null
        onUpdateRef.current()
      }, debounceMs)
    }

    const source = new EventSource(url)

    source.onopen = () => {
      setConnected(true)
      if (hasConnectedOnce) {
        // Re-sync state missed while disconnected.
        onUpdateRef.current()
      }
      hasConnectedOnce = true
    }

    source.addEventListener('events', () => {
      scheduleUpdate()
    })

    source.addEventListener('model', () => {
      onModelUpdateRef.current?.()
    })

    source.onerror = () => {
      setConnected(false)
    }

    return () => {
      setConnected(false)
      if (timer !== null) {
        window.clearTimeout(timer)
      }
      source.close()
    }
  }, [url, debounceMs, enabled])

  return { connected }
}

