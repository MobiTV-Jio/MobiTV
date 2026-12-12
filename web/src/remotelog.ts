import { Platform } from './platform'
import { Store } from './store'
import { VERSION } from './version'

/**
 * Ships diagnostic lines to Supabase when the user has turned on Debug mode in Settings, so a reported issue can be
 * investigated without needing physical access to the TV. Off by default; ships nothing otherwise.
 */
const REST_URL = 'https://oqqvqxdrhuaiyldqmlii.supabase.co/rest/v1/drm_logs'
const ANON_KEY = 'sb_publishable_id0B76Ldi9Gs5oMLjRO1Xg_tzYCUG5p'

let sessionId = ''
function session(): string {
  if (!sessionId) sessionId = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
  return sessionId
}

export function remoteLog(tag: string, event: string, detail: string) {
  if (!Store.debugMode) return
  try {
    const full = JSON.stringify({ msg: detail, platform: Platform.name, chromium: Platform.chromium, app: VERSION, signedIn: Store.loggedIn })
    fetch(REST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON_KEY, Authorization: 'Bearer ' + ANON_KEY, Prefer: 'return=minimal' },
      body: JSON.stringify({ session: session(), channel: tag, event, detail: full }),
    }).catch(() => {})
  } catch { /* best effort: a log call must never break the app */ }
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

/**
 * Shaka's own GapJumpingController calls video.play() internally, with no .catch(), as part of its stall/gap
 * recovery -- if our stop() pauses the video while that's in flight (e.g. switching channels quickly), the
 * browser rejects it as "interrupted by a call to pause()". Confirmed live: this fires repeatedly on ordinary
 * channel switching with no effect on playback, so it's not an app bug to report, just an expected race between
 * Shaka's internals and our own pause() -- outside our control, since we can't attach a catch to Shaka's promise.
 */
export function isBenignPlayInterrupted(msg: string): boolean {
  return /interrupted by a (new load request|call to pause)/i.test(msg)
}

/** Ships an uncaught error or rejection app-wide. Call once at startup. */
export function installCrashHandler() {
  window.addEventListener('error', (e) => remoteLog('app', 'uncaught_error', `${e.message} at ${e.filename}:${e.lineno}`))
  window.addEventListener('unhandledrejection', (e) => {
    const msg = String((e.reason && e.reason.message) || e.reason)
    if (!isBenignPlayInterrupted(msg)) remoteLog('app', 'unhandled_rejection', msg)
  })
}
