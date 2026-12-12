import { describe, expect, it } from 'vitest'
import { isBenignPlayInterrupted } from '../src/remotelog'

describe('isBenignPlayInterrupted', () => {
  it('recognises the pause-interruption message Shaka\'s gap jumper triggers', () => {
    expect(isBenignPlayInterrupted('The play() request was interrupted by a call to pause(). https://goo.gl/LdLk22')).toBe(true)
  })

  it('recognises the new-load-request variant of the same race', () => {
    expect(isBenignPlayInterrupted('The play() request was interrupted by a new load request.')).toBe(true)
  })

  it('does not swallow an unrelated rejection', () => {
    expect(isBenignPlayInterrupted('NetworkError: Failed to fetch')).toBe(false)
  })
})
