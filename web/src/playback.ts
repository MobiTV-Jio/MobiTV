import Hls from 'hls.js'
import type * as DashJs from 'dashjs'
import * as Api from './api'
import { Epg } from './catalog'
import { Platform } from './platform'
import { Store } from './store'
import { remoteLog } from './remotelog'
import { StallWatchdog } from './stallwatchdog'
import { patchXhrTimeoutEnforcement } from './xhrtimeout'
import { LANG_CODES, type Channel, type Play, type Program } from './types'

/** Stream lookup and playback (port of Streams.kt + the player/preview wiring). Jio HLS goes through hls.js; free streams use the TV's own player. */

export interface Resolved { cur: Program | null; nxt: Program | null; play: Play; at: number }

/**
 * Confirmed live (Brave devtools + a direct OPTIONS replay): the Widevine licence endpoint's CORS preflight
 * allows only a specific header list, which doesn't include subscriberId, userId, osVersion or crmid -- sending
 * them anyway makes the browser block the whole licence request as a CORS error before it's ever sent, which is
 * what was actually breaking every DASH channel ("DRM: licenser error ... XHR error, status is 0"), not the
 * manifest fetch. ExoPlayer has no browser CORS model, so Android (Streams.kt) sends the full header set fine.
 */
export function licenseHeaders(headers: Record<string, string>): Record<string, string> {
  const drop = new Set(['subscriberId', 'userId', 'osVersion', 'crmid'])
  const out: Record<string, string> = {}
  for (const k of Object.keys(headers)) if (!drop.has(k)) out[k] = headers[k]
  return out
}

/** Looks up the guide and stream URL for [ch]. Free channels play their own URL. */
export async function resolve(ch: Channel): Promise<Resolved> {
  if (ch.url) return { cur: null, nxt: null, play: { url: ch.url, dash: ch.url.split('?')[0].slice(-4) === '.mpd', license: '' }, at: Date.now() }
  const epg = await Epg.load(ch.id)
  const cur = Epg.now(epg)
  return { cur, nxt: Epg.next(epg), play: await Api.streamUrl(ch, cur), at: Date.now() }
}

/** Catch-up playback of a specific past programme, bypassing the live now-playing lookup. */
export async function resolveCatchup(ch: Channel, p: Program): Promise<Resolved> {
  return { cur: p, nxt: null, play: await Api.catchupUrl(ch, p), at: Date.now() }
}

/** Jio puts a token in the master playlist URL and wants it on every later request; browsers can't replay the CDN cookie, but the raw token works as a query. */
export const tokenOf = (url: string) => { const m = /[?&]__hdnea__=([^&]+)/.exec(url); return m ? m[1] : '' }
export const withToken = (u: string, tok: string) => (tok && u.indexOf('__hdnea__') < 0 ? u + (u.indexOf('?') < 0 ? '?' : '&') + '__hdnea__=' + tok : u)

function b64ToBuf(b64: string): ArrayBuffer {
  const bin = atob(b64); const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return u.buffer
}

/** Luna's bridge only carries JSON strings, so the raw Widevine challenge/license bytes travel as base64. */
export function bufToB64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf)
  let bin = ''
  for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i])
  return btoa(bin)
}

/**
 * Tizen has no helper service for the key fetch. fetch() from a real Tizen webview gets refused by Jio's backend in
 * cases where an identical request works over XMLHttpRequest or a native stack -- some lower-level difference
 * (most likely TLS/connection fingerprinting) that header spoofing alone doesn't explain. XHR is the other request
 * primitive Tizen's older Chromium build offers, and it goes through a different path internally, so it's worth
 * trying here instead of fetch() for just this one request.
 */
export function fetchKeyViaXhr(url: string, headers: Record<string, string>): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', url, true)
    xhr.responseType = 'arraybuffer'
    for (const k of Object.keys(headers)) xhr.setRequestHeader(k, headers[k])
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status > 299) return reject(new Error('key HTTP ' + xhr.status))
      const data = xhr.response as ArrayBuffer
      if (!data || !data.byteLength) return reject(new Error('key response was empty'))
      resolve(data)
    }
    xhr.onerror = () => reject(new Error('key HTTP 0'))
    xhr.send()
  })
}

/**
 * Live diagnostic logs showed the manifest itself loading fine (HTTP 200, confirmed via watchManifestXhr below)
 * while the player still silently hangs until the watchdog gives up -- no DRM session ever starts, no error ever
 * fires. dash.js auto-enables "low latency" mode per representation whenever the manifest's own
 * availabilityTimeComplete attribute is "false" (common for live DASH), and in that mode it loads media segments
 * with window.fetch() instead of XMLHttpRequest. fetch() to this CDN is already known to get silently refused on
 * real Tizen hardware (see fetchKeyViaXhr above) -- which never surfaces as a dash.js error, just an indefinite
 * hang exactly like the one reported. Rewriting the attribute in the manifest response, before dash.js parses
 * it, keeps every segment request on the XHR loader instead.
 */
export function disableLowLatencySignal(manifestXml: string): string {
  return manifestXml.replace(/(availabilityTimeComplete\s*=\s*)"false"/gi, '$1"true"')
}

export interface Level { index: number; height: number; bitrate: number }
export interface AudioOpt { index: number; name: string; key: string; selected: boolean }

export class Engine {
  hls: Hls | null = null
  dash: DashJs.MediaPlayerClass | null = null
  gen = 0
  ch: Channel | null = null
  onFirstFrame: (() => void) | null = null
  onError: ((msg: string) => void) | null = null
  onTracks: (() => void) | null = null
  private audioApplied = ''
  // Polls the element directly instead of trusting hls.js/dash.js to report trouble -- our CDN/Widevine hangs on
  // webOS have repeatedly turned out to be cases where neither library ever fires an error/timeout event at all.
  // Covers both a stream that never starts and one that silently freezes after playing fine for a while, which the
  // single startup-only setTimeout this replaced had no way to catch.
  private readonly watchdog: StallWatchdog
  private stopping = false

  constructor(public video: HTMLVideoElement, private preview = false) {
    this.watchdog = new StallWatchdog({
      probe: () => ({ currentTime: video.currentTime, readyState: video.readyState, networkState: video.networkState, paused: video.paused, seeking: video.seeking }),
      onStalled: (reason) => this.logError(reason === 'timeout' ? 'Timed out waiting for playback to start' : 'Playback stalled'),
    })
    video.addEventListener('playing', () => { if (this.onFirstFrame) this.onFirstFrame() })
    // used to only forward this for free (direct-<video>-src) channels, on the assumption hls.js/dash.js always
    // report their own failures -- but a CDM-level DRM failure (e.g. an HDCP/output-restricted key status) can set
    // video.error without either library's own error event ever firing, silently freezing playback with no retry
    video.addEventListener('error', () => { if (!this.stopping && this.ch) this.logError('media error ' + (video.error ? video.error.code : '')) })
  }

  /** Every playback error passes through here so Debug mode sees it too, without each call site remembering to log. */
  private logError(msg: string) {
    remoteLog('player', 'error', (this.ch ? this.ch.name + ': ' : '') + msg)
    if (this.onError) this.onError(msg)
  }

  load(ch: Channel, r: Resolved) {
    this.stop(); this.ch = ch; this.audioApplied = ''
    const g = this.gen
    const v = this.video
    v.muted = this.preview
    // dash.js retries a failed MPD fetch 3 times by default (10s timeout + a short gap each = ~31s worst case), so
    // DASH channels get a longer startup budget than other streams to avoid tearing the player down before that
    // finishes.
    this.watchdog.start(r.play.dash ? 40_000 : 20_000)
    if (ch.url) { // third-party stream: no CORS needed, no Jio tokens ever sent
      // Chromium (desktop, Electron, and most TV WebKit builds) has no native HLS support in <video src>, so an
      // .m3u8 free-channel URL silently fails there (FFmpegDemuxer: open context failed) even though the exact
      // same code plays it fine on Safari/iOS, which does support it natively. Route those through hls.js, same
      // as Jio's own HLS channels below; anything else (direct mp4/ts) keeps using the plain <video> element.
      if (r.play.url.split('?')[0].slice(-5) === '.m3u8' && Hls.isSupported()) {
        const hls = new Hls({ enableWorker: false, maxBufferLength: this.preview ? 8 : 30, backBufferLength: 10 })
        this.hls = hls
        hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal && g === this.gen) this.logError(d.details) })
        hls.loadSource(r.play.url); hls.attachMedia(v); v.play().catch(() => {})
        return
      }
      v.src = r.play.url; v.play().catch(() => {}); return
    }
    // Diagnostic only, never blocks playback: on Tizen the manifest XHR has been failing with no HTTP status at
    // all (network failure or a CORS rejection -- JS can't tell which apart). The native relay (service.js) makes
    // the same request over a plain Node https client with no browser CORS model, so comparing its result against
    // the browser's own failure tells us whether this is a WebKit/CORS problem or the device really can't reach
    // the CDN at all.
    if (Platform.canRelay) {
      Platform.relay('fetchBytes', { url: r.play.url }).then((res) => {
        remoteLog('player', 'probe', (ch.name || '') + ': manifest via relay -> ' + (res && res.returnValue ? 'HTTP ' + res.status + ' (' + res.length + 'b)' : (res && res.errorText)))
      }).catch((e) => { remoteLog('player', 'probe', (ch.name || '') + ': manifest via relay failed: ' + String((e as Error) && (e as Error).message || e)) })
    }
    if (r.play.dash) return this.loadDash(ch, r, g)
    const tok = tokenOf(r.play.url)
    const Base = (Hls as any).DefaultConfig.loader
    const chId = ch.id
    class KeyLoader extends Base {
      load(context: any, config: any, callbacks: any) {
        if (String(context.url).indexOf('.pkey') < 0) return super.load(context, config, callbacks)
        const t0 = performance.now()
        const done = (data: ArrayBuffer) => {
          const t1 = performance.now()
          callbacks.onSuccess({ url: context.url, data }, { aborted: false, loaded: data.byteLength, retry: 0, total: data.byteLength, chunkCount: 1, bwEstimate: 0, loading: { start: t0, first: t1, end: t1 }, parsing: { start: t1, end: t1 }, buffering: { start: 0, first: 0, end: 0 } }, context, null)
        }
        const fail = (e: unknown) => callbacks.onError({ code: 0, text: String((e as Error) && (e as Error).message) }, context, null, {})
        // Tizen has no helper service, and asking hls.js's own XHR loader to carry the auth headers (via xhrSetup) was
        // only ever "best effort" -- some never reached Jio's CDN, which is why encrypted channels 403'd on the key
        // fetch. A direct, authenticated request for just this one request carries them instead (see fetchKeyViaXhr).
        if (Platform.isTizen) {
          fetchKeyViaXhr(context.url, Api.authHeaders(chId, 0)).then(done).catch(fail)
          return
        }
        if (Platform.isWindows) {
          Platform.relay('fetchBytes', { url: context.url, headers: Api.authHeaders(chId, 0) }).then((res) => {
            if (!res.returnValue || res.status !== 200 || !res.base64) throw new Error('key HTTP ' + (res.status || res.errorText))
            done(b64ToBuf(res.base64))
          }).catch(fail)
          return
        }
        if (!Platform.hasService) return super.load(context, config, callbacks)
        Platform.luna('fetchBytes', { url: context.url, headers: Api.authHeaders(chId, 0) }).then((res) => {
          if (!res.returnValue || res.status !== 200 || !res.base64) throw new Error('key HTTP ' + (res.status || res.errorText))
          done(b64ToBuf(res.base64))
        }).catch(fail)
      }
    }
    const hls = new Hls({
      loader: KeyLoader as any, enableWorker: false, startFragPrefetch: true,
      maxBufferLength: this.preview ? 8 : 30, backBufferLength: 10,
      xhrSetup: (xhr: XMLHttpRequest, u: string) => {
        if (u.indexOf('.pkey') >= 0) return // the stream key: KeyLoader above fetches it directly (Luna on webOS, fetch() on Tizen), never through this loader
        if (tok && u.indexOf('__hdnea__') < 0) xhr.open('GET', withToken(u, tok), true)
      },
    })
    this.hls = hls
    hls.on(Hls.Events.MANIFEST_PARSED, (_e, d) => {
      if (!this.preview) return
      let cap = -1
      d.levels.forEach((l, i) => { if (l.height && l.height <= 480 && (cap < 0 || l.height >= d.levels[cap].height)) cap = i })
      if (cap >= 0) hls.autoLevelCapping = cap
    })
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { this.applyAudio(); if (this.onTracks) this.onTracks() })
    hls.on(Hls.Events.LEVEL_SWITCHED, () => { if (this.onTracks) this.onTracks() })
    hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal && g === this.gen) this.logError(d.details + ((d as any).response ? ' ' + (d as any).response.code : '')) })
    hls.loadSource(r.play.url); hls.attachMedia(v)
    v.play().catch(() => {})
  }

  /**
   * Channels Jio only serves as DASH/Widevine now (their legacy AES-HLS path is dead for some channels; see
   * parsePlay). Mirrors Streams.kt's DashMediaSource setup: the same auth headers go on the manifest/segment
   * requests and the licence request. The CDN authorises the manifest via its signed URL and then sets a
   * same-path cookie for segments (see the Set-Cookie on the .mpd response), so segment requests need credentials
   * sent, not the auth headers themselves.
   */
  private async loadDash(ch: Channel, r: Resolved, g: number) {
    try {
      patchXhrTimeoutEnforcement()
      const v = this.video
      const headers = Api.authHeaders(ch.id, r.cur ? r.cur.srno : 0)
      const dashjs = await import('dashjs') // heavy and DOM-dependent: only pulled in for channels that actually need it
      if (g !== this.gen) return // the user moved on before this loaded
      const player = dashjs.MediaPlayer().create()
      this.dash = player
      // Protection events (KEY_MESSAGE, KEY_SESSION_CREATED, ...) live on the separate Protection factory's own
      // events, not on MediaPlayer's -- confirmed live: player.on((dashjs.MediaPlayer as any).events.KEY_MESSAGE, ...)
      // threw "event type cannot be null or undefined" since that key is simply absent there.
      const PE = (dashjs as any).Protection && (dashjs as any).Protection.events
      const relayLicense = r.play.license && Platform.canRelay && !!(PE && PE.KEY_MESSAGE)
      if (r.play.license && !relayLicense) {
        player.setProtectionData({ 'com.widevine.alpha': { serverURL: r.play.license, httpRequestHeaders: licenseHeaders(headers) } })
      }
      // Confirmed live: Jio's licenser 403s any request carrying a browser Origin header, which no web client can
      // remove -- dash.js's own license filters can't help either, since it always performs the actual send itself
      // via its own XHR (see _doLicenseRequest). So on webOS and Tizen we leave protectionData's serverURL unset
      // (dash.js's internal auto-fetch then silently no-ops, see _issueLicenseRequest's NO_LICENSE_SERVER_URL path)
      // and instead take the raw CDM challenge off the public KEY_MESSAGE event, relay it through the platform's
      // native service (service.js / tizen/service/index.js -- a plain Node https request, no Origin header), and
      // feed the response straight into the raw EME session ourselves. Confirmed live: ProtectionController's own
      // public API has no updateKeySession (that only exists on the internal protectionModel dash.js keeps private)
      // -- but sessionToken.session on the event IS the real W3C MediaKeySession (see ProtectionModel_01b's
      // createSessionToken), so session.update() is the documented, supported way to complete an EME flow dash.js
      // itself didn't finish.
      if (relayLicense) {
        player.on(PE.KEY_MESSAGE, (e: any) => {
          const sessionToken = e && e.data && e.data.sessionToken
          const message = e && e.data && e.data.message
          if (!sessionToken || !sessionToken.session || !message || !(message as ArrayBuffer).byteLength) return
          Platform.relay('postBytes', { url: r.play.license, headers: licenseHeaders(headers), base64: bufToB64(message) }).then((res) => {
            if (!res.returnValue || res.status < 200 || res.status > 299 || !res.base64) throw new Error('licence HTTP ' + (res.status || res.errorText))
            return sessionToken.session.update(b64ToBuf(res.base64))
          }).catch((e2) => {
            if (g === this.gen) this.logError('dash licence relay failed: ' + String((e2 as Error) && (e2 as Error).message || e2))
          })
        })
      }
      // MPD itself is excluded: it's authorised by its own signed URL, not the cookie, and asking for credentials
      // on that cross-origin request needs the CDN's CORS response to allow credentials too. On Tizen the manifest
      // fetch was failing with dash.js's generic "is not available" loader error (no CORS message reaches us) --
      // dropping credentials from just this request is the untried fix for that; needs a live Tizen retest.
      for (const t of ['MediaSegment', 'InitializationSegment']) {
        try { player.setXHRWithCredentialsForType(t, true) } catch { /* older dash.js: ignore */ }
      }
      // Tried matching Android's Streams.kt, which sends these same auth headers on every manifest/segment request
      // via ExoPlayer's setDefaultRequestProperties(headers) -- confirmed live (Brave devtools) that this breaks
      // it worse: those headers aren't "simple" for CORS, so the browser preflights with OPTIONS first, and the
      // CDN's OPTIONS response carries duplicate Access-Control-Allow-* headers (apparently from two layers --
      // a wildcard shield layer plus the origin's own), which Chrome rejects outright as a CORS error before the
      // real GET is ever sent. A plain GET with only the manifest's own signed-URL token, no preflight, is what
      // actually gets a clean single-origin response. ExoPlayer has no browser CORS model, so the native app never
      // hits this; the web build has to leave these headers off.
      try {
        player.addResponseInterceptor((resp: any) => {
          if (typeof resp.data === 'string' && resp.data.indexOf('availabilityTimeComplete') >= 0) resp.data = disableLowLatencySignal(resp.data)
          return resp
        })
      } catch { /* older dash.js: ignore */ }
      player.on('error', (e: any) => {
        // Confirmed live: leaving serverURL unset so our own KEY_MESSAGE relay owns licensing (see above) still
        // makes dash.js's own internal auto-fetch attempt run and fail with error 111 (no license server URL) --
        // and unlike LICENSE_REQUEST_COMPLETE's error path, this one *does* reach the generic error channel, even
        // though playback is actually fine (the real licence came back through the relay). Expected and harmless
        // only when we deliberately did that; on any other codec/platform a 111 is still a real DRM setup error.
        if (relayLicense && e && e.error && e.error.code === 111) return
        if (g === this.gen) this.logError('dash ' + (e && e.error && (e.error.code || e.error)) + (e && e.error && e.error.message ? ' ' + e.error.message : ''))
      })
      player.initialize(v, r.play.url, true)
    } catch (e) {
      // dash.js assumes browser APIs an older TV webview may not have; a throw here would otherwise be an unhandled
      // rejection that never reaches onError, leaving the UI stuck on "Loading..." with no way out
      if (g === this.gen) this.logError('dash setup failed: ' + String((e as Error) && (e as Error).message || e))
    }
  }

  stop() {
    this.gen++
    this.watchdog.stop()
    if (this.hls) { try { this.hls.destroy() } catch { /* ignore */ } this.hls = null }
    if (this.dash) { try { this.dash.destroy() } catch { /* ignore */ } this.dash = null }
    this.stopping = true
    const v = this.video
    v.pause(); v.removeAttribute('src'); try { v.load() } catch { /* ignore */ }
    this.stopping = false
  }

  // ---- quality
  levels(): Level[] {
    if (!this.hls) return []
    const seen: { [h: string]: boolean } = {}; const out: Level[] = []
    this.hls.levels.forEach((l, i) => { const k = String(l.height || l.bitrate); if (!seen[k]) { seen[k] = true; out.push({ index: i, height: l.height || 0, bitrate: l.bitrate || 0 }) } })
    return out.sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)
  }
  /** -1 = Auto. */
  get fixedLevel(): number { return this.hls ? this.hls.currentLevel === this.hls.loadLevel && !(this.hls as any).autoLevelEnabled ? this.hls.currentLevel : -1 : -1 }
  setLevel(i: number) { if (this.hls) this.hls.currentLevel = i }
  get autoLevel(): boolean { return this.hls ? !!(this.hls as any).autoLevelEnabled : true }
  get levelHeight(): number { return this.hls && this.hls.currentLevel >= 0 && this.hls.levels[this.hls.currentLevel] ? this.hls.levels[this.hls.currentLevel].height : 0 }

  // ---- audio
  audios(): AudioOpt[] {
    if (!this.hls) return []
    const sel = this.hls.audioTrack
    return this.hls.audioTracks.map((t: any, i: number) => ({ index: i, name: langName(t.lang) || t.name || 'Track ' + (i + 1), key: t.lang || t.name || '', selected: i === sel }))
  }
  setAudio(i: number) { if (this.hls) this.hls.audioTrack = i }

  /** Re-selects the audio language the user last chose on this channel; with no choice, prefers the channel's own language, then the chosen ones. */
  private applyAudio() {
    const ch = this.ch; if (!ch || !this.hls || this.audioApplied === ch.id) return
    const opts = this.audios(); if (!opts.length) return
    this.audioApplied = ch.id
    const saved = Store.audioPref(ch.id)
    let pick = saved ? opts.find((o) => o.key === saved) : undefined
    if (!pick && ch.lang > 0) {
      const prefer = [LANG_CODES[ch.lang]].concat(Store.langs.map((l) => LANG_CODES[l])).filter(Boolean)
      for (const code of prefer) { pick = opts.find((o) => o.key.toLowerCase().indexOf(code) === 0); if (pick) break }
    }
    if (pick && !pick.selected) this.setAudio(pick.index)
  }
}

const LANG_NAMES: { [k: string]: string } = { hi: 'Hindi', en: 'English', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam', kn: 'Kannada', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati', pa: 'Punjabi', ur: 'Urdu', or: 'Odia', as: 'Assamese', ne: 'Nepali', fr: 'French', bho: 'Bhojpuri' }
export function langName(code: string | undefined): string { if (!code) return ''; const c = code.toLowerCase().split('-')[0]; return LANG_NAMES[c] || (code.length <= 3 ? code.toUpperCase() : code) }
