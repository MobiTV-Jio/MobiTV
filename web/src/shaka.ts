/**
 * The testable pieces of the Shaka DASH/Widevine path (web/src/playback.ts's loadShaka): request filtering and the
 * licence-relay scheme plugin. Kept decoupled from the real shaka.Player object, which only exists in a browser.
 */

/**
 * Confirmed live (Brave devtools + a direct OPTIONS replay): the Widevine licence endpoint's CORS preflight
 * allows only a specific header list, which doesn't include subscriberId, userId, osVersion or crmid -- sending
 * them anyway makes the browser block the whole licence request as a CORS error before it's ever sent. ExoPlayer
 * has no browser CORS model, so Android sends the full header set fine.
 */
export function licenseHeaders(headers: Record<string, string>): Record<string, string> {
  const drop = new Set(['subscriberId', 'userId', 'osVersion', 'crmid'])
  const out: Record<string, string> = {}
  for (const k of Object.keys(headers)) if (!drop.has(k)) out[k] = headers[k]
  return out
}

/** shaka.net.NetworkingEngine.RequestType's stable values (a documented part of Shaka's public API). */
export const REQUEST_TYPE = { MANIFEST: 0, SEGMENT: 1, LICENSE: 2 } as const

export interface ShakaRequest { headers: Record<string, string>; allowCrossSiteCredentials?: boolean }

/**
 * The CDN authorises the manifest via its own signed URL and then sets a same-path cookie for segments (see the
 * Set-Cookie on the .mpd response), so segment requests need credentials sent, not the auth headers. The manifest
 * itself is excluded: asking for credentials on that cross-origin request needs the CDN's CORS response to allow
 * credentials too, and licence requests carry the channel's own headers instead (see licenseHeaders above).
 */
export function applyShakaRequestFilter(type: number, request: ShakaRequest, channelHeaders: Record<string, string>): void {
  if (type === REQUEST_TYPE.SEGMENT) { request.allowCrossSiteCredentials = true; return }
  if (type === REQUEST_TYPE.LICENSE) Object.assign(request.headers, licenseHeaders(channelHeaders))
}

/**
 * Jio's licenser 403s any request carrying a browser Origin header, which no web client can remove. Routing the
 * licence URL through a scheme Shaka doesn't know (registered below with createLicenseRelayPlugin) hands the
 * actual transport to us: we relay the raw CDM challenge through the platform's native service (service.js /
 * tizen/service/index.js -- a plain Node https request, no Origin header) and hand the response back to Shaka's
 * own DRM engine, which still owns session creation and completion.
 */
export const RELAY_SCHEME = 'vistaarlic'
const RELAY_PREFIX = RELAY_SCHEME + '://relay/'

export function toRelayUrl(realUrl: string): string { return RELAY_PREFIX + encodeURIComponent(realUrl) }
export function fromRelayUrl(relayUrl: string): string { return decodeURIComponent(relayUrl.slice(RELAY_PREFIX.length)) }

export interface RelayResult { returnValue: boolean; status: number; base64?: string; errorText?: string }

export interface LicenseRelayDeps {
  relay: (url: string, headers: Record<string, string>, base64Body: string) => Promise<RelayResult>
  // a getter, not a snapshot: registerScheme is a one-time global registration (see ensureShakaSetup in
  // playback.ts), but the channel's auth headers are different on every load().
  headers: () => Record<string, string>
  bufToB64: (b: ArrayBuffer) => string
  b64ToBuf: (b64: string) => ArrayBuffer
  // shaka.util.AbortableOperation -- not abortable on our side, so onAbort is a no-op.
  AbortableOperation: new (promise: Promise<unknown>, onAbort: () => Promise<void>) => unknown
}

/**
 * shaka.util.Error's own .message getter just renders "Shaka Error <code>" when no explicit message was set,
 * which was all the first build's logs showed for every failure. The real cause -- the network/relay error that
 * triggered it -- travels in .data instead (e.g. LICENSE_REQUEST_FAILED wraps the underlying request error as
 * data[0]), so pull that out too.
 */
export function describeShakaError(err: { code?: unknown; data?: unknown[] } | null | undefined): string {
  if (!err) return 'unknown'
  const parts = [String(err.code)]
  if (Array.isArray(err.data)) {
    for (const d of err.data) {
      if (d && typeof (d as { message?: unknown }).message === 'string') parts.push(String((d as { message: string }).message))
      else if (d && typeof (d as { code?: unknown }).code !== 'undefined') parts.push('code=' + (d as { code: unknown }).code)
    }
  }
  return parts.join(' | ')
}

/** A shaka.extern.SchemePlugin for the RELAY_SCHEME registered above. */
export function createLicenseRelayPlugin(deps: LicenseRelayDeps) {
  return (uri: string, request: { body: ArrayBuffer | ArrayBufferView | null }) => {
    const realUrl = fromRelayUrl(uri)
    const body = request.body as ArrayBuffer
    const promise = deps.relay(realUrl, licenseHeaders(deps.headers()), deps.bufToB64(body)).then((res) => {
      if (!res.returnValue || res.status < 200 || res.status > 299 || !res.base64) {
        throw new Error('licence HTTP ' + (res.status || res.errorText))
      }
      return { data: deps.b64ToBuf(res.base64), headers: {}, uri, originalUri: uri, status: res.status }
    })
    return new deps.AbortableOperation(promise, () => Promise.resolve())
  }
}
