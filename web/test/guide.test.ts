import { describe, expect, it } from 'vitest'
import { blockAction } from '../src/ui/guide'
import type { Program } from '../src/types'

const p = (catchup: boolean): Program => ({ srno: 1, title: 'A', showtime: '090000', start: 0, end: 1, desc: '', catchup })

describe('guide block action', () => {
  it('plays live for the airing block or a channel with no programme', () => {
    expect(blockAction(p(true), true, false)).toBe('live')
    expect(blockAction(null, false, false)).toBe('live')
  })
  it('only selects a future programme, even one flagged catchup-available', () => {
    expect(blockAction(p(true), false, false)).toBe('select')
    expect(blockAction(p(false), false, false)).toBe('select')
  })
  it('plays catch-up for a past, catch-up-available programme', () => {
    expect(blockAction(p(true), false, true)).toBe('catchup')
  })
  it('is unavailable for a past programme without catch-up', () => {
    expect(blockAction(p(false), false, true)).toBe('unavailable')
  })
})
