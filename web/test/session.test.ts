import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Api from '../src/api'
import { Catalog } from '../src/catalog'
import { Store } from '../src/store'
import type { Channel } from '../src/types'

const chans = ['1', '2', '3'].map((id) => ({ id, name: 'C' + id, url: '', lang: 1 }) as Channel)
/** Every stream lookup says 419; the refresh call answers [refresh]. */
function jio(refresh: number) {
  const calls = { refresh: 0 }
  vi.stubGlobal('fetch', async (url: string) => {
    const isRefresh = url.indexOf('refreshtoken') >= 0
    if (isRefresh) calls.refresh++
    return { status: isRefresh ? refresh : 419, text: async () => '{}' }
  })
  return calls
}
const signIn = () => { Api.Session.expired = false; Store.save({ sso: 's', auth: 'a', refresh: 'r', lb: '', uniqueId: 'u', subscriberId: 'x', uid: 'y' }); Store.put('deviceId', 'd') }
afterEach(() => vi.unstubAllGlobals())

describe('expired session', () => {
  it('treats only a refusal as expired', () => {
    expect([400, 401, 403, 419].every(Api.refreshRejected)).toBe(true)
    expect([200, 408, 429, 500, 503].some(Api.refreshRejected)).toBe(false)
  })
  it('stops asking once Jio refuses the refresh token', async () => {
    signIn(); const calls = jio(401)
    await expect(Api.streamUrl(chans[0], null)).rejects.toThrow('Playback HTTP 419')
    await expect(Api.streamUrl(chans[1], null)).rejects.toThrow('Playback HTTP 419')
    expect(Api.Session.expired).toBe(true)
    expect(calls.refresh).toBe(1)
  })
  it('stays signed in when the refresh fails for a temporary reason', async () => {
    signIn(); jio(503)
    await expect(Api.streamUrl(chans[0], null)).rejects.toThrow('Playback HTTP 419')
    expect(Api.Session.expired).toBe(false)
  })
  it('keeps the saved channels when a full check hits a dead session', async () => {
    signIn(); jio(401)
    Store.put('ok', '1,2'); Store.put('okAt', '1')
    Catalog.all = chans; Catalog.playable.clear(); Catalog.scanning = true
    Catalog.scan(chans, 0) // generation 0 = the current one before any start()
    await new Promise((r) => setTimeout(r, 50))
    expect(Catalog.scanning).toBe(false)
    expect(Array.from(Catalog.playable).sort()).toEqual(['1', '2'])
    expect(Store.str('ok')).toBe('1,2')
    expect(Store.str('okAt')).toBe('1')
  })
})
