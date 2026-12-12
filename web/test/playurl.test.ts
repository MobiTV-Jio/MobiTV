import { describe, expect, it } from 'vitest'
import { parsePlay } from '../src/api'

const mpdOf = (url: string) => ({ result: url, key: 'https://license/' })

describe('parsePlay', () => {
  it('uses the HLS result when it is a modern working path', () => {
    const play = parsePlay({ result: 'https://cdn/bpk-tv/Some_MOB/Live/index.m3u8?x=1', mpd: mpdOf('https://cdn/bpk-tv/Some_MOB/WDVLive/index.mpd') })
    expect(play.url).toBe('https://cdn/bpk-tv/Some_MOB/Live/index.m3u8?x=1')
    expect(play.dash).toBe(false)
  })

  // Confirmed live on Android (same geturl API): Sony SAB's `result` 404s on this old pre-"/bpk-tv/" CDN layout --
  // Jio never marks it dead with a "/Fallback/" path like it does elsewhere, it just silently serves a broken stream.
  it('falls back to DASH for the old pre-bpk-tv CDN layout even without a Fallback marker', () => {
    const play = parsePlay({ result: 'https://cdn/Sony_SAB/Sony_SAB.m3u8?x=1', mpd: mpdOf('https://cdn/bpk-tv/Sony_SAB_MOB/WDVLive/index.mpd') })
    expect(play.url).toBe('https://cdn/bpk-tv/Sony_SAB_MOB/WDVLive/index.mpd')
    expect(play.dash).toBe(true)
  })

  it('falls back to DASH when the HLS result is the dead Fallback path', () => {
    const play = parsePlay({
      result: 'https://cdn/bpk-tv/Star_Plus_HD_MOB/Fallback/index.m3u8?x=1',
      mpd: mpdOf('https://cdn/bpk-tv/Star_Plus_HD_MOB/WDVLive/index.mpd?x=1'),
    })
    expect(play.url).toBe('https://cdn/bpk-tv/Star_Plus_HD_MOB/WDVLive/index.mpd?x=1')
    expect(play.dash).toBe(true)
    expect(play.license).toBe('https://license/')
  })

  it('uses the Fallback path anyway when no mpd is offered', () => {
    const play = parsePlay({ result: 'https://cdn/bpk-tv/Some_MOB/Fallback/index.m3u8?x=1' })
    expect(play.url).toBe('https://cdn/bpk-tv/Some_MOB/Fallback/index.m3u8?x=1')
    expect(play.dash).toBe(false)
  })
})
