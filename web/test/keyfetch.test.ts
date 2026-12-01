import { describe, expect, it, vi, afterEach } from 'vitest'
import { fetchKeyViaXhr } from '../src/playback'

class FakeXhr {
  static instances: FakeXhr[] = []
  headers: Record<string, string> = {}
  status = 0
  response: ArrayBuffer | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  responseType = ''
  method = ''
  url = ''
  open(method: string, url: string) { this.method = method; this.url = url; FakeXhr.instances.push(this) }
  setRequestHeader(k: string, v: string) { this.headers[k] = v }
  send() { /* test drives onload/onerror directly */ }
}

afterEach(() => { vi.unstubAllGlobals(); FakeXhr.instances = [] })

describe('fetchKeyViaXhr', () => {
  it('resolves with the response body and sends every header on a 200', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr as any)
    const p = fetchKeyViaXhr('https://cdn/key.pkey', { uniqueId: 'u1', accesstoken: 't1' })
    const xhr = FakeXhr.instances[0]
    expect(xhr.method).toBe('GET')
    expect(xhr.headers).toEqual({ uniqueId: 'u1', accesstoken: 't1' })
    xhr.status = 200
    xhr.response = new Uint8Array([1, 2, 3]).buffer
    xhr.onload!()
    expect(new Uint8Array(await p)).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('rejects on a non-2xx status', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr as any)
    const p = fetchKeyViaXhr('https://cdn/key.pkey', {})
    const xhr = FakeXhr.instances[0]
    xhr.status = 403
    xhr.onload!()
    await expect(p).rejects.toThrow('key HTTP 403')
  })

  it('rejects on an empty response body', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr as any)
    const p = fetchKeyViaXhr('https://cdn/key.pkey', {})
    const xhr = FakeXhr.instances[0]
    xhr.status = 200
    xhr.response = new ArrayBuffer(0)
    xhr.onload!()
    await expect(p).rejects.toThrow('key response was empty')
  })

  it('rejects on a network-level error', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr as any)
    const p = fetchKeyViaXhr('https://cdn/key.pkey', {})
    const xhr = FakeXhr.instances[0]
    xhr.onerror!()
    await expect(p).rejects.toThrow('key HTTP 0')
  })
})
