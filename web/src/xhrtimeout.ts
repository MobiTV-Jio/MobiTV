/**
 * Confirmed live on an LG webOS build (Supabase logs): XMLHttpRequest.timeout is accepted but the browser never
 * fires the native 'timeout' event when a request stalls -- the connection just hangs forever, so dash.js's own
 * manifest/segment retry never kicks in. abort() itself works fine there; only the browser's own timer is broken.
 * This enforces the timeout ourselves with a plain setTimeout that calls abort() -- dash.js's XHRLoader reacts to
 * the resulting 'loadend' the same way it reacts to a real timeout, retrying as normal.
 */
let patched = false
let forcedAbortCallback: ((url: string) => void) | undefined

/** @param onForcedAbort called right before we force an abort the browser's own timeout should have done -- lets
 * callers log it, to tell "recovered via our own enforcement" apart from a normal browser timeout in diagnostics.
 * Safe to call more than once: the prototype is only wrapped the first time, but the callback updates every call. */
export function patchXhrTimeoutEnforcement(onForcedAbort?: (url: string) => void) {
  forcedAbortCallback = onForcedAbort
  if (patched || typeof XMLHttpRequest === 'undefined') return
  patched = true
  const open = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string, ...rest: unknown[]) {
    ;(this as any)._patchedUrl = url
    return open.apply(this, [method, url, ...rest] as any)
  }
  const send = XMLHttpRequest.prototype.send
  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, ...args: unknown[]) {
    const ms = this.timeout
    if (ms > 0) {
      const timer = setTimeout(() => {
        try { forcedAbortCallback?.((this as any)._patchedUrl || ''); this.abort() } catch { /* already finished */ }
      }, ms)
      this.addEventListener('loadend', () => clearTimeout(timer))
    }
    return send.apply(this, args as any)
  }
}
