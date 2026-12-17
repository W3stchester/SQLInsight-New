import net from 'node:net'

export interface GeoInfo {
  country: string | null
  region: string | null
  city: string | null
  lat: number | null
  lon: number | null
}

const EMPTY_GEO: GeoInfo = {
  country: null,
  region: null,
  city: null,
  lat: null,
  lon: null,
}

const LOCAL_GEO: GeoInfo = {
  country: 'Local',
  region: 'Private',
  city: 'localhost',
  lat: null,
  lon: null,
}

const cache = new Map<string, GeoInfo>()

function normalizeIp(ip: string): string {
  const trimmed = ip.trim()
  if (trimmed.startsWith('::ffff:')) return trimmed.slice(7)
  return trimmed
}

function isPrivateOrLoopback(rawIp: string): boolean {
  const ip = normalizeIp(rawIp)
  const ver = net.isIP(ip)
  if (ver === 0) return true
  if (ver === 6) {
    const lower = ip.toLowerCase()
    return lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')
  }
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true
  const [a, b] = parts
  if (a === 127 || a === 10 || a === 0) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 169 && b === 254) return true
  return false
}

export async function geolocate(rawIp: string | null | undefined): Promise<GeoInfo> {
  if (!rawIp) return { ...EMPTY_GEO }
  const ip = normalizeIp(rawIp)
  if (cache.has(ip)) return cache.get(ip)!

  if (isPrivateOrLoopback(ip)) {
    cache.set(ip, LOCAL_GEO)
    return { ...LOCAL_GEO }
  }

  const token = (process.env.IPINFO_TOKEN || '').trim()
  let result: GeoInfo = { ...EMPTY_GEO }

  try {
    if (token) {
      const res = await fetch(`https://ipinfo.io/${encodeURIComponent(ip)}/json?token=${encodeURIComponent(token)}`, {
        signal: AbortSignal.timeout(4000),
      })
      if (res.ok) {
        const d = (await res.json()) as Record<string, unknown>
        const loc = typeof d.loc === 'string' ? d.loc.split(',') : []
        result = {
          country: (d.country as string) ?? null,
          region: (d.region as string) ?? null,
          city: (d.city as string) ?? null,
          lat: loc[0] ? Number(loc[0]) : null,
          lon: loc[1] ? Number(loc[1]) : null,
        }
        if (cache.size >= 4096) cache.clear()
        cache.set(ip, result)
        return result
      }
    }

    const res = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,regionName,city,lat,lon`,
      { signal: AbortSignal.timeout(4000) },
    )
    if (res.ok) {
      const d = (await res.json()) as Record<string, unknown>
      if (d.status === 'success') {
        result = {
          country: (d.countryCode as string) || (d.country as string) || null,
          region: (d.regionName as string) ?? null,
          city: (d.city as string) ?? null,
          lat: typeof d.lat === 'number' ? d.lat : null,
          lon: typeof d.lon === 'number' ? d.lon : null,
        }
      }
    }
  } catch {
    // Graceful fallback when outbound geoip fails or times out
  }

  if (cache.size >= 4096) cache.clear()
  cache.set(ip, result)
  return result
}
