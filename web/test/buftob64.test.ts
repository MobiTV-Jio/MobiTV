import { describe, expect, it } from 'vitest'
import { bufToB64 } from '../src/playback'

describe('bufToB64', () => {
  it('base64-encodes raw bytes for transport over Luna (which only carries JSON strings)', () => {
    const bytes = new Uint8Array([0, 1, 2, 253, 254, 255, 72, 105]) // includes 'Hi' and non-ASCII bytes
    expect(bufToB64(bytes.buffer)).toBe(Buffer.from(bytes).toString('base64'))
  })

  it('round-trips an empty buffer', () => {
    expect(bufToB64(new ArrayBuffer(0))).toBe('')
  })
})
