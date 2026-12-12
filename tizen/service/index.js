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

// Not an open proxy: Jio's own hosts, plus videograph.ai -- confirmed live as the licence server some channels
// (e.g. Movies Now HD) use instead of Jio's own, a DRM vendor Jio itself routes through, not an arbitrary host.
function allowed(host) { return /(^|\.)(jio\.com|videograph\.ai)$/i.test(host || ''); }

// Confirmed live: this TV's Web Service runtime throws "base64 is not a function" from Buffer.from(str, 'base64')
// / buf.toString('base64') -- some Tizen firmware's Buffer is a partial shim, not real Node's. Binary strings (one
// JS char per byte) over http/https's own write()/end()/setEncoding('binary') need no Buffer at all.
var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64ToBinary(b64) {
  var str = String(b64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  var out = '';
  for (var i = 0; i < str.length; i += 4) {
    var e1 = B64.indexOf(str.charAt(i)), e2 = B64.indexOf(str.charAt(i + 1)), e3 = B64.indexOf(str.charAt(i + 2)), e4 = B64.indexOf(str.charAt(i + 3));
    if (e1 < 0 || e2 < 0) break;
    out += String.fromCharCode((e1 << 2) | (e2 >> 4));
    if (e3 >= 0) out += String.fromCharCode(((e2 & 15) << 4) | (e3 >> 2));
    if (e4 >= 0) out += String.fromCharCode(((e3 & 3) << 6) | e4);
  }
  return out;
}
function binaryToB64(bin) {
  var out = '';
  for (var i = 0; i < bin.length; i += 3) {
    var b1 = bin.charCodeAt(i), b2 = bin.charCodeAt(i + 1), b3 = bin.charCodeAt(i + 2);
    var hasB2 = i + 1 < bin.length, hasB3 = i + 2 < bin.length;
    out += B64.charAt(b1 >> 2);
    out += B64.charAt(((b1 & 3) << 4) | (hasB2 ? b2 >> 4 : 0));
    out += hasB2 ? B64.charAt(((b2 & 15) << 2) | (hasB3 ? b3 >> 6 : 0)) : '=';
    out += hasB3 ? B64.charAt(b3 & 63) : '=';
  }
  return out;
}

function relay(method, a, cb) {
  try {
    var u = url.parse(String(a.url || ''));
    if (u.protocol !== 'https:' || !allowed(u.hostname)) { return cb({ returnValue: false, errorText: 'host not allowed' }); }
    var body = method === 'POST' ? b64ToBinary(a.base64) : null;
    var headers = {};
    var src = a.headers || {};
    Object.keys(src).forEach(function (k) { if (k.toLowerCase() !== 'origin' && k.toLowerCase() !== 'host') { headers[k] = String(src[k]); } });
    headers['User-Agent'] = 'plaYtv/7.1.8 (Linux;Android 11) ExoPlayerLib/1.3.1';
    if (body) headers['Content-Length'] = body.length;
    var done = false;
    function once(o) { if (!done) { done = true; cb(o); } }
    var req = https.request({ hostname: u.hostname, port: u.port || 443, path: u.path, method: method, headers: headers }, function (res) {
      res.setEncoding('binary');
      var bin = ''; var size = 0;
      res.on('data', function (c) { size += c.length; if (bin.length <= 65536) { bin += c; } });
      res.on('end', function () {
        once({ returnValue: true, status: res.statusCode, length: size, base64: bin.length <= 65536 ? binaryToB64(bin) : '' });
      });
    });
    req.on('error', function (e) { once({ returnValue: false, errorText: String(e && e.message) }); });
    req.setTimeout(10000, function () { req.abort(); once({ returnValue: false, errorText: 'timeout' }); });
    if (body) req.end(body, 'binary'); else req.end();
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
