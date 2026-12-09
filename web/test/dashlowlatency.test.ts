import { describe, expect, it } from 'vitest'
import { disableLowLatencySignal } from '../src/playback'

describe('disableLowLatencySignal', () => {
  it('rewrites availabilityTimeComplete="false" to "true"', () => {
    const mpd = '<SegmentTemplate availabilityTimeComplete="false" duration="2"/>'
    expect(disableLowLatencySignal(mpd)).toBe('<SegmentTemplate availabilityTimeComplete="true" duration="2"/>')
  })

  it('rewrites every occurrence, case-insensitively, and leaves the rest untouched', () => {
    const mpd = '<A AvailabilityTimeComplete="false"/><B availabilityTimeComplete="false"/><C x="false"/>'
    expect(disableLowLatencySignal(mpd)).toBe('<A AvailabilityTimeComplete="true"/><B availabilityTimeComplete="true"/><C x="false"/>')
  })

  it('leaves a manifest with no such attribute unchanged', () => {
    const mpd = '<MPD><Representation id="1"/></MPD>'
    expect(disableLowLatencySignal(mpd)).toBe(mpd)
  })
})
