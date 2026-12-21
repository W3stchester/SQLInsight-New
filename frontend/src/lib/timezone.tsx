import { createContext, useContext, useState, type ReactNode } from 'react'
import { DEFAULT_TIMEZONE, isAllowedTimeZone } from './format'

const STORAGE_KEY = 'sql-sniffer-timezone'

function readInitialTimeZone(): 'Asia/Tehran' | 'UTC' {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (isAllowedTimeZone(saved)) {
      return saved
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TIMEZONE
}

interface TimeZoneContextValue {
  timeZone: 'Asia/Tehran' | 'UTC'
  setTimeZone: (tz: string) => void
}

const TimeZoneContext = createContext<TimeZoneContextValue>({
  timeZone: DEFAULT_TIMEZONE,
  setTimeZone: () => {},
})

export function TimeZoneProvider({ children }: { children: ReactNode }) {
  const [timeZone, setTimeZoneState] = useState<'Asia/Tehran' | 'UTC'>(readInitialTimeZone)

  const setTimeZone = (tz: string) => {
    const safeTz: 'Asia/Tehran' | 'UTC' = isAllowedTimeZone(tz) ? tz : DEFAULT_TIMEZONE
    setTimeZoneState(safeTz)
    try {
      window.localStorage.setItem(STORAGE_KEY, safeTz)
    } catch {
      // ignore storage errors
    }
  }

  return (
    <TimeZoneContext.Provider value={{ timeZone, setTimeZone }}>
      {children}
    </TimeZoneContext.Provider>
  )
}

export function useTimeZone() {
  return useContext(TimeZoneContext)
}
