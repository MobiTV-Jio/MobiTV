/**
 * One-off diagnostic shipper for the webOS DRM-session investigation: posts events to Supabase so we can see what a
 * real TV's CDM is doing without a way to pull logs off the device. Not meant to ship in a normal release build.
 */
const REST_URL = 'https://oqqvqxdrhuaiyldqmlii.supabase.co/rest/v1/drm_logs'
const ANON_KEY = 'sb_publishable_id0B76Ldi9Gs5oMLjRO1Xg_tzYCUG5p'

let sessionId = ''
function session(): string {
  if (!sessionId) sessionId = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
  return sessionId
}

export function remoteLog(channel: string, event: string, detail: string) {
  try {
    fetch(REST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON_KEY, Authorization: 'Bearer ' + ANON_KEY, Prefer: 'return=minimal' },
      body: JSON.stringify({ session: session(), channel, event, detail }),
    }).catch(() => {})
  } catch { /* ignore */ }
}

/** Pulls a few safe, serializable fields out of a dash.js event (its `error`/`session` objects aren't always JSON-safe). */
export function safeDetail(e: any): string {
  try {
    const o: any = {}
    for (const k of ['status', 'code', 'message', 'sessionId', 'mediaKeySessionType']) if (e && e[k] !== undefined) o[k] = String(e[k])
    if (e && e.error) o.error = String((e.error as any).message || e.error)
    return JSON.stringify(o)
  } catch { return 'unserializable' }
}
