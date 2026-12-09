// Dev-only harness: serves web/dist in a desktop browser with a PalmServiceBridge shim injected, so the webOS
// licence-relay path (Platform.luna -> service.js) can be exercised without real webOS hardware. The shim's calls
// land on this same Node process, which calls the *actual* service.js handlers -- so the real relay logic (and a
// real Node https request to Jio, with no browser Origin header) runs, not a re-implementation of it.
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as serviceHandlers from '../../webos/services/com.vistaar.tv.webos.service/service.js'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, '..', 'dist')
const PORT = 5181

const SHIM = `
<script>
window.PalmServiceBridge = function () {
  this.call = function (uri, paramsJson) {
    var method = uri.split('/').pop()
    var self = this
    fetch('/__luna/' + method, { method: 'POST', body: paramsJson })
      .then(function (r) { return r.text() })
      .then(function (t) { if (self.onservicecallback) self.onservicecallback(t) })
      .catch(function (e) { if (self.onservicecallback) self.onservicecallback(JSON.stringify({ returnValue: false, errorText: String(e) })) })
  }
}
</script>`

const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' }

createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/__luna/')) {
    const method = req.url.slice('/__luna/'.length)
    const handler = serviceHandlers[method]
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      if (!handler) { res.writeHead(404); return res.end(JSON.stringify({ returnValue: false, errorText: 'no such method' })) }
      let payload = {}
      try { payload = JSON.parse(body || '{}') } catch { /* empty call */ }
      handler(payload, (out) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out)) })
    })
    return
  }
  let path = req.url === '/' ? '/index.html' : req.url
  const file = join(dist, path)
  if (!file.startsWith(dist) || !existsSync(file)) { res.writeHead(404); return res.end('not found') }
  const ext = path.slice(path.lastIndexOf('.'))
  let content = readFileSync(file)
  if (path === '/index.html') content = content.toString().replace('<script src="app.js">', SHIM + '<script src="app.js">')
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
  res.end(content)
}).listen(PORT, () => console.log('webOS relay test harness on http://localhost:' + PORT))
