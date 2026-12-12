import { describe, expect, it } from 'vitest'
import { Engine } from '../src/playback'
import type { Channel } from '../src/types'

const ch = { id: '471', url: '' } as Channel

/** The project has no DOM lib wired into vitest; a minimal stand-in for the bits Engine actually touches on a <video>. */
class FakeVideo {
  listeners: Record<string, Array<() => void>> = {}
  error: unknown = null
  muted = false
  addEventListener(name: string, cb: () => void) { (this.listeners[name] ||= []).push(cb) }
  fire(name: string) { (this.listeners[name] || []).forEach((cb) => cb()) }
  pause() {}
  removeAttribute(_name: string) {}
  load() {}
  play() { return Promise.resolve() }
}

describe('Engine video error forwarding', () => {
  it('forwards a native video error for a Jio (non-free) channel', () => {
    const video = new FakeVideo() as any
    const engine = new Engine(video)
    ;(engine as any).ch = ch
    let msg = ''
    engine.onError = (m) => { msg = m }
    video.fire('error')
    expect(msg).toContain('media error')
  })

  it('does not forward a video error raised during stop()', () => {
    const video = new FakeVideo() as any
    const engine = new Engine(video)
    ;(engine as any).ch = ch
    let calls = 0
    engine.onError = () => { calls++ }
    video.removeAttribute = (name: string) => { video.fire('error') }
    engine.stop()
    expect(calls).toBe(0)
  })
})
