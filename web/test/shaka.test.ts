import { describe, expect, it } from 'vitest'
import {
  applyShakaRequestFilter, createLicenseRelayPlugin, describeShakaError, fromRelayUrl, licenseHeaders, REQUEST_TYPE,
  toRelayUrl,
} from '../src/shaka'

describe('licenseHeaders', () => {
  it('drops headers the Jio licence endpoint\'s CORS preflight does not allow, keeping the rest', () => {
    const all = {
      uniqueId: 'u', ssotoken: 's', accesstoken: 'a', subscriberId: 'sub', deviceId: 'd', userId: 'user',
      os: 'android', devicetype: 'phone', appkey: 'k', appName: 'n', versioncode: '424', osVersion: '11',
      'x-platform': 'android', usergroup: 'g', lbcookie: '1', channelid: '1', srno: '0', crmid: 'c',
    }
    expect(licenseHeaders(all)).toEqual({
      uniqueId: 'u', ssotoken: 's', accesstoken: 'a', deviceId: 'd',
      os: 'android', devicetype: 'phone', appkey: 'k', appName: 'n', versioncode: '424',
      'x-platform': 'android', usergroup: 'g', lbcookie: '1', channelid: '1', srno: '0',
    })
  })
})

describe('applyShakaRequestFilter', () => {
  it('turns on credentials for segment requests, without touching headers', () => {
    const req = { headers: {} }
    applyShakaRequestFilter(REQUEST_TYPE.SEGMENT, req, { uniqueId: 'u' })
    expect(req).toEqual({ headers: {}, allowCrossSiteCredentials: true })
  })

  it('merges filtered headers into a licence request, leaving credentials untouched', () => {
    const req = { headers: { existing: '1' } }
    applyShakaRequestFilter(REQUEST_TYPE.LICENSE, req, { uniqueId: 'u', subscriberId: 'drop-me' })
    expect(req).toEqual({ headers: { existing: '1', uniqueId: 'u' } })
  })

  it('leaves a manifest request untouched', () => {
    const req = { headers: {} }
    applyShakaRequestFilter(REQUEST_TYPE.MANIFEST, req, { uniqueId: 'u' })
    expect(req).toEqual({ headers: {} })
  })
})

describe('describeShakaError', () => {
  it('reports unknown for a missing error', () => { expect(describeShakaError(null)).toBe('unknown') })

  it('reports just the code when there is no wrapped data', () => {
    expect(describeShakaError({ code: 6007 })).toBe('6007')
  })

  it('pulls the message out of a wrapped error in data', () => {
    expect(describeShakaError({ code: 6007, data: [new Error('licence HTTP 403')] })).toBe('6007 | licence HTTP 403')
  })

  it('falls back to a wrapped object\'s own code when it has no message', () => {
    expect(describeShakaError({ code: 6007, data: [{ code: 1002 }] })).toBe('6007 | code=1002')
  })
})

describe('relay URL round trip', () => {
  it('recovers the exact original URL, including query params', () => {
    const real = 'https://license.jio.com/widevine?token=a&b=c'
    expect(fromRelayUrl(toRelayUrl(real))).toBe(real)
  })
})

class FakeAbortableOperation {
  constructor(public promise: Promise<unknown>, public onAbort: () => Promise<void>) {}
}

describe('createLicenseRelayPlugin', () => {
  const b64ToBuf = (b64: string) => new TextEncoder().encode(b64).buffer
  const bufToB64 = (b: ArrayBuffer) => new TextDecoder().decode(b)

  it('relays the challenge and resolves with the decoded licence bytes', async () => {
    const calls: unknown[] = []
    const plugin = createLicenseRelayPlugin({
      relay: (url, headers, body) => { calls.push([url, headers, body]); return Promise.resolve({ returnValue: true, status: 200, base64: 'the-licence' }) },
      headers: () => ({ uniqueId: 'u', subscriberId: 'drop-me' }),
      bufToB64, b64ToBuf,
      AbortableOperation: FakeAbortableOperation as any,
    })
    const realUrl = 'https://license.jio.com/widevine'
    const op = plugin(toRelayUrl(realUrl), { body: new TextEncoder().encode('challenge').buffer }) as FakeAbortableOperation
    const res: any = await op.promise
    expect(new TextDecoder().decode(res.data)).toBe('the-licence')
    expect(calls).toEqual([[realUrl, { uniqueId: 'u' }, 'challenge']])
  })

  it('rejects when the relay reports a non-2xx status', async () => {
    const plugin = createLicenseRelayPlugin({
      relay: () => Promise.resolve({ returnValue: false, status: 403 }),
      headers: () => ({}), bufToB64, b64ToBuf,
      AbortableOperation: FakeAbortableOperation as any,
    })
    const op = plugin(toRelayUrl('https://license.jio.com/widevine'), { body: new ArrayBuffer(0) }) as FakeAbortableOperation
    await expect(op.promise).rejects.toThrow('licence HTTP 403')
  })
})
