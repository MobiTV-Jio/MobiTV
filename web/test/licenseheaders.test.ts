import { describe, expect, it } from 'vitest'
import { licenseHeaders } from '../src/playback'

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
