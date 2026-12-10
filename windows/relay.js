// Jio's key and licence servers reject requests carrying a browser Origin header, which Electron's renderer can
// never remove on its own request. This runs in the main process -- a plain Node https request from here carries
// no Origin at all. Same relay contract as webos/services/com.vistaar.tv.webos.service/service.js and
// tizen/service/index.js (fetchBytes/postBytes), ported from the latter almost verbatim.
const https = require('https')
const url = require('url')

function allowed(host) { return /(^|\.)jio\.com$/i.test(host || '') } // not an open proxy: Jio hosts only

function relay(method, a) {
  return new Promise((resolve) => {
    try {
      const u = url.parse(String((a && a.url) || ''))
      if (u.protocol !== 'https:' || !allowed(u.hostname)) return resolve({ returnValue: false, errorText: 'host not allowed' })
      const body = method === 'POST' ? Buffer.from(String((a && a.base64) || ''), 'base64') : null
      const headers = {}
      const src = (a && a.headers) || {}
      Object.keys(src).forEach((k) => { if (k.toLowerCase() !== 'origin' && k.toLowerCase() !== 'host') headers[k] = String(src[k]) })
      headers['User-Agent'] = 'plaYtv/7.1.8 (Linux;Android 11) ExoPlayerLib/1.3.1'
      if (body) headers['Content-Length'] = body.length
      let done = false
      const once = (o) => { if (!done) { done = true; resolve(o) } }
      const req = https.request({ hostname: u.hostname, port: u.port || 443, path: u.path, method, headers }, (res) => {
        const chunks = []; let size = 0
        res.on('data', (c) => { size += c.length; if (size <= 65536) chunks.push(c) })
        res.on('end', () => { const resBody = Buffer.concat(chunks); once({ returnValue: true, status: res.statusCode, length: size, base64: size <= 65536 ? resBody.toString('base64') : '' }) })
      })
      req.on('error', (e) => once({ returnValue: false, errorText: String(e && e.message) }))
      req.setTimeout(10000, () => { req.destroy(); once({ returnValue: false, errorText: 'timeout' }) })
      req.end(body)
    } catch (e) {
      resolve({ returnValue: false, errorText: String(e && e.message) })
    }
  })
}

module.exports.fetchBytes = (payload) => relay('GET', payload || {})
module.exports.postBytes = (payload) => relay('POST', payload || {})
