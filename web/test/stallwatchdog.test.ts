import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StallWatchdog, type StallProbe } from '../src/stallwatchdog'

const HAVE_NOTHING = 0
const HAVE_CURRENT_DATA = 2
const HAVE_FUTURE_DATA = 3
const NETWORK_NO_SOURCE = 3

function probeOf(p: Partial<StallProbe>): StallProbe {
  return { currentTime: 0, readyState: HAVE_NOTHING, networkState: 0, paused: false, seeking: false, ...p }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('StallWatchdog', () => {
  it('fires "timeout" if playback never produces a frame within the budget', () => {
    let reason = ''
    const wd = new StallWatchdog({ probe: () => probeOf({}), onStalled: (r) => { reason = r }, pollMs: 1000 })
    wd.start(5000)
    vi.advanceTimersByTime(5000)
    expect(reason).toBe('timeout')
  })

  it('does not fire while currentTime keeps advancing', () => {
    let time = 0
    let fired = false
    const wd = new StallWatchdog({ probe: () => probeOf({ currentTime: time, readyState: HAVE_CURRENT_DATA }), onStalled: () => { fired = true }, pollMs: 1000, freezeTicks: 3 })
    wd.start(5000)
    for (let i = 0; i < 20; i++) { time += 1; vi.advanceTimersByTime(1000) }
    expect(fired).toBe(false)
  })

  it('fires "stall" after freezeTicks consecutive frozen polls once playback has started', () => {
    let time = 0
    let reason = ''
    const probe = () => probeOf({ currentTime: time, readyState: HAVE_NOTHING })
    const wd = new StallWatchdog({ probe, onStalled: (r) => { reason = r }, pollMs: 1000, freezeTicks: 3 })
    wd.start(5000)
    time = 1; vi.advanceTimersByTime(1000) // starts progressing
    vi.advanceTimersByTime(3000) // 3 frozen ticks, no further progress, not buffered
    expect(reason).toBe('stall')
  })

  it('does not treat a frozen-but-fully-buffered tick as a stall', () => {
    let time = 1
    let fired = false
    const probe = () => probeOf({ currentTime: time, readyState: HAVE_FUTURE_DATA })
    const wd = new StallWatchdog({ probe, onStalled: () => { fired = true }, pollMs: 1000, freezeTicks: 3 })
    wd.start(5000)
    vi.advanceTimersByTime(1000) // starts progressing
    vi.advanceTimersByTime(10_000) // frozen for a while, but readyState says fully buffered
    expect(fired).toBe(false)
  })

  it('does not count paused/seeking ticks as frozen', () => {
    let fired = false
    const probe = () => probeOf({ currentTime: 1, readyState: HAVE_NOTHING, paused: true })
    const wd = new StallWatchdog({ probe, onStalled: () => { fired = true }, pollMs: 1000, freezeTicks: 3 })
    wd.start(5000)
    vi.advanceTimersByTime(10_000)
    expect(fired).toBe(false)
  })

  it('fires "timeout" immediately when the element reports no source at all', () => {
    let reason = ''
    const probe = () => probeOf({ networkState: NETWORK_NO_SOURCE })
    const wd = new StallWatchdog({ probe, onStalled: (r) => { reason = r }, pollMs: 1000 })
    wd.start(30_000)
    vi.advanceTimersByTime(1000)
    expect(reason).toBe('timeout')
  })

  it('fires only once', () => {
    let calls = 0
    const wd = new StallWatchdog({ probe: () => probeOf({}), onStalled: () => { calls++ }, pollMs: 1000 })
    wd.start(1000)
    vi.advanceTimersByTime(10_000)
    expect(calls).toBe(1)
  })

  it('stop() silences a watchdog that has not fired yet', () => {
    let fired = false
    const wd = new StallWatchdog({ probe: () => probeOf({}), onStalled: () => { fired = true }, pollMs: 1000 })
    wd.start(5000)
    vi.advanceTimersByTime(2000)
    wd.stop()
    vi.advanceTimersByTime(10_000)
    expect(fired).toBe(false)
  })
})
