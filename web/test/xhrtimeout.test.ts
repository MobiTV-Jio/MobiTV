import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { patchXhrTimeoutEnforcement } from '../src/xhrtimeout'

class FakeXhr {
  timeout = 0
  aborted = false
  listeners: Record<string, Array<() => void>> = {}
  open(_method: string, _url: string) { /* no-op */ }
  addEventListener(name: string, cb: () => void) { (this.listeners[name] ||= []).push(cb) }
  fire(name: string) { (this.listeners[name] || []).forEach((cb) => cb()) }
  send() { /* nothing: the patch wraps this */ }
  abort() { this.aborted = true }
}

beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('XMLHttpRequest', FakeXhr as any) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('patchXhrTimeoutEnforcement', () => {
  it('aborts a request that never fires the native timeout event', () => {
    patchXhrTimeoutEnforcement()
    const xhr = new FakeXhr() as any
    xhr.timeout = 5000
    xhr.send()
    vi.advanceTimersByTime(5000)
    expect(xhr.aborted).toBe(true)
  })

  it('does not abort a request that completes before its timeout', () => {
    patchXhrTimeoutEnforcement()
    const xhr = new FakeXhr() as any
    xhr.timeout = 5000
    xhr.send()
    xhr.fire('loadend')
    vi.advanceTimersByTime(5000)
    expect(xhr.aborted).toBe(false)
  })

  it('reports the request url to onForcedAbort when it has to force the abort', () => {
    let reported = ''
    patchXhrTimeoutEnforcement((url) => { reported = url })
    const xhr = new FakeXhr() as any
    xhr.open('GET', 'https://cdn/index.mpd')
    xhr.timeout = 5000
    xhr.send()
    vi.advanceTimersByTime(5000)
    expect(reported).toBe('https://cdn/index.mpd')
  })

  it('does nothing when no timeout is set', () => {
    patchXhrTimeoutEnforcement()
    const xhr = new FakeXhr() as any
    xhr.send()
    vi.advanceTimersByTime(60_000)
    expect(xhr.aborted).toBe(false)
  })
})
