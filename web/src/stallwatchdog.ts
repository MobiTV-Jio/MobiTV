/**
 * Detects a stream that never starts, or one that silently stalls mid-playback, by polling the video element
 * directly instead of trusting hls.js/dash.js to report it. Ported from the pattern in lennylxx/webos-iptv-player
 * (src/utils/stall-watchdog.ts, startup-watchdog.ts): our own CDN/Widevine hangs on webOS have repeatedly turned
 * out to be cases where neither library ever fires an error/timeout event at all, so a polling check that only
 * looks at the element's own state can't be fooled by a library staying silent.
 */
export interface StallProbe {
  currentTime: number
  readyState: number // HTMLMediaElement.readyState
  networkState: number // HTMLMediaElement.networkState
  paused: boolean
  seeking: boolean
}

export interface StallWatchdogOptions {
  probe: () => StallProbe
  onStalled: (reason: 'timeout' | 'stall') => void
  pollMs?: number
  /** Consecutive frozen polls, once playback has started, before declaring a mid-stream stall. */
  freezeTicks?: number
}

// Inlined (not imported from the DOM lib) because this module is unit-tested in the Node env, where
// HTMLMediaElement is undefined.
const HAVE_CURRENT_DATA = 2
const HAVE_FUTURE_DATA = 3
const NETWORK_NO_SOURCE = 3

export class StallWatchdog {
  private readonly probe: () => StallProbe
  private readonly onStalled: (reason: 'timeout' | 'stall') => void
  private readonly pollMs: number
  private readonly freezeTicks: number

  private timer: ReturnType<typeof setInterval> | null = null
  private lastTime = -1
  private startedProgress = false
  private frozenTicks = 0
  private elapsedMs = 0
  private fired = false

  constructor(opts: StallWatchdogOptions) {
    this.probe = opts.probe
    this.onStalled = opts.onStalled
    this.pollMs = opts.pollMs ?? 1000
    this.freezeTicks = opts.freezeTicks ?? 15
  }

  /** @param startTimeoutMs how long to allow before the very first progress, before declaring 'timeout'. */
  start(startTimeoutMs: number) {
    this.stop()
    this.lastTime = -1
    this.startedProgress = false
    this.frozenTicks = 0
    this.elapsedMs = 0
    this.fired = false
    this.timer = setInterval(() => this.tick(startTimeoutMs), this.pollMs)
  }

  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  }

  private fire(reason: 'timeout' | 'stall') {
    if (this.fired) return
    this.fired = true
    this.stop()
    this.onStalled(reason)
  }

  private tick(startTimeoutMs: number) {
    const p = this.probe()
    this.elapsedMs += this.pollMs

    // A paused or scrubbing stream isn't a stall.
    if (p.paused || p.seeking) { this.lastTime = p.currentTime; this.frozenTicks = 0; return }

    if (!this.startedProgress) {
      if (p.currentTime > 0 || p.readyState >= HAVE_CURRENT_DATA) { this.startedProgress = true; this.lastTime = p.currentTime; return }
      if (p.networkState === NETWORK_NO_SOURCE || this.elapsedMs >= startTimeoutMs) this.fire('timeout')
      return
    }

    if (p.currentTime > this.lastTime) { this.lastTime = p.currentTime; this.frozenTicks = 0; return }
    this.lastTime = p.currentTime
    // Frozen but fully buffered is a momentary hiccup, not a stall.
    if (p.readyState >= HAVE_FUTURE_DATA) { this.frozenTicks = 0; return }
    this.frozenTicks++
    if (this.frozenTicks >= this.freezeTicks) this.fire('stall')
  }
}
