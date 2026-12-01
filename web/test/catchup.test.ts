import { describe, expect, it, vi, afterEach } from 'vitest'
import * as Api from '../src/api'

afterEach(() => vi.unstubAllGlobals())

describe('catch-up availability', () => {
  it('parses isCatchupAvailable per programme', async () => {
    vi.stubGlobal('fetch', async () => ({ status: 200, text: async () => JSON.stringify({ epg: [
      { srno: 1, showname: 'A', showtime: '090000', startEpoch: 1700000000, endEpoch: 1700003600, description: '', isCatchupAvailable: true },
      { srno: 2, showname: 'B', showtime: '100000', startEpoch: 1700003600, endEpoch: 1700007200, description: '', isCatchupAvailable: false },
    ] }) }))
    const result = await Api.epg('1')
    expect(result.map((p) => p.catchup)).toEqual([true, false])
  })
})
