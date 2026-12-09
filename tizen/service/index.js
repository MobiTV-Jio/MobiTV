// Tizen Web Service companion for Vistaar. Same reasoning as the webOS helper service (see
// webos/services/com.vistaar.tv.webos.service/service.js): Jio's key and licence servers reject requests carrying
// a browser Origin header, which the UI app's own webview can never remove. This runs as a separate process
// outside that webview, so a plain Node https request from here carries no Origin at all.
//
// ES5 + built-ins only, one file: Tizen's docs describe the service as a lighter-weight JS runtime than the UI
// app's, and firmwares vary in what Node version (if any) actually backs it -- keep this as close to the metal
// as possible so it has the best chance of running on whatever this TV's firmware gives it.
var http = require('http');
var https = require('https');
var url = require('url');

var PORT = 47583; // arbitrary, unlikely to collide; bound to loopback only, never reachable off the TV

function allowed(host) { return /(^|\.)jio\.com$/i.test(host || ''); } // not an open proxy: Jio hosts only

function relay(method, a, cb) {
  try {
    var u = url.parse(String(a.url || ''));
    if (u.protocol !== 'https:' || !allowed(u.hostname)) { return cb({ returnValue: false, errorText: 'host not allowed' }); }
    var body = method === 'POST' ? Buffer.from(String(a.base64 || ''), 'base64') : null;
    var headers = {};
    var src = a.headers || {};
    Object.keys(src).forEach(function (k) { if (k.toLowerCase() !== 'origin' && k.toLowerCase() !== 'host') { headers[k] = String(src[k]); } });
    headers['User-Agent'] = 'plaYtv/7.1.8 (Linux;Android 11) ExoPlayerLib/1.3.1';
    if (body) headers['Content-Length'] = body.length;
    var done = false;
    function once(o) { if (!done) { done = true; cb(o); } }
    var req = https.request({ hostname: u.hostname, port: u.port || 443, path: u.path, method: method, headers: headers }, function (res) {
      var chunks = []; var size = 0;
      res.on('data', function (c) { size += c.length; if (size <= 65536) { chunks.push(c); } });
      res.on('end', function () {
        var resBody = Buffer.concat(chunks);
        once({ returnValue: true, status: res.statusCode, length: size, base64: size <= 65536 ? resBody.toString('base64') : '' });
      });
    });
    req.on('error', function (e) { once({ returnValue: false, errorText: String(e && e.message) }); });
    req.setTimeout(10000, function () { req.abort(); once({ returnValue: false, errorText: 'timeout' }); });
    req.end(body);
  } catch (e) {
    cb({ returnValue: false, errorText: String(e && e.message) });
  }
}

function fetchBytes(payload, cb) { relay('GET', payload || {}, cb); }
function postBytes(payload, cb) { relay('POST', payload || {}, cb); }
var handlers = { fetchBytes: fetchBytes, postBytes: postBytes };

var server = null;
function start() {
  if (server) return;
  server = http.createServer(function (req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    var name = (req.url || '').replace(/^\//, '').split('?')[0];
    var handler = handlers[name];
    if (req.method !== 'POST' || !handler) { res.writeHead(404); return res.end(JSON.stringify({ returnValue: false, errorText: 'no such method' })); }
    var body = '';
    req.on('data', function (c) { body += c; });
    req.on('end', function () {
      var payload = {};
      try { payload = JSON.parse(body || '{}'); } catch (e) { /* empty call */ }
      handler(payload, function (out) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out)); });
    });
  });
  server.listen(PORT, '127.0.0.1');
}

module.exports.onStart = start;
module.exports.onStop = function () { if (server) { try { server.close(); } catch (e) { /* ignore */ } server = null; } };
start(); // defensive: some firmwares reportedly don't call onStart reliably
