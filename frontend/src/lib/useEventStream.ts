import { useEffect, useRef, useState } from 'react'

type StreamHandlers = Record<'events' | 'monitor' | 'settings' | 'connect', () => void>

export function useEventStream(handlers: StreamHandlers) {
  const [connected, setConnected] = useState(false)
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  useEffect(() => {
    const source = new EventSource('/api/events/stream')
    const timers = new Map<string, number>()

    source.onopen = () => {
      setConnected(true)
      handlersRef.current.connect()
    }
    source.onerror = () => setConnected(false)

    for (const type of ['events', 'monitor', 'settings'] as const) {
      source.addEventListener(type, () => {
        if (timers.has(type)) return
        timers.set(type, window.setTimeout(() => {
          timers.delete(type)
          handlersRef.current[type]()
        }, 120))
      })
    }

    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer)
      source.close()
    }
  }, [])

  return { connected }
}

