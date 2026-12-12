// Helper service for the Vistaar webOS app. It relays requests to Jio hosts and returns the (small) body
// base64-encoded. Why a service: Jio's key and licence servers reject requests carrying a browser Origin header,
// which web code cannot remove; Node's own https client never adds one.
var https = require('https');
var url = require('url');

// Not an open proxy: Jio's own hosts, plus videograph.ai -- confirmed live as the licence server some channels
// (e.g. Movies Now HD) use instead of Jio's own, a DRM vendor Jio itself routes through, not an arbitrary host.
function allowed(host) { return /(^|\.)(jio\.com|videograph\.ai)$/i.test(host || ''); }

// Confirmed live on a real Tizen TV: that platform's Web Service runtime throws "base64 is not a function" from
// Buffer.from(str, 'base64') / buf.toString('base64') -- some TV firmware's Buffer is a partial shim, not real
// Node's. Binary strings (one JS char per byte) over http/https's own write()/end()/setEncoding('binary') need no
// Buffer at all, so the same risk doesn't apply here either.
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

function relay(method, a, reply) {
  try {
    var u = url.parse(String(a.url || ''));
    if (u.protocol !== 'https:' || !allowed(u.hostname)) { return reply({ returnValue: false, errorText: 'host not allowed' }); }
    var body = method === 'POST' ? b64ToBinary(a.base64) : null;
    var headers = {};
    var src = a.headers || {};
    Object.keys(src).forEach(function (k) { if (k.toLowerCase() !== 'origin' && k.toLowerCase() !== 'host') { headers[k] = String(src[k]); } });
    headers['User-Agent'] = 'plaYtv/7.1.8 (Linux;Android 11) ExoPlayerLib/1.3.1';
    if (body) headers['Content-Length'] = body.length;
    var done = false;
    function once(o) { if (!done) { done = true; reply(o); } }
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
    reply({ returnValue: false, errorText: String(e && e.message) });
  }
}

function fetchBytes(payload, reply) { relay('GET', payload || {}, reply); }
// For the Widevine licence POST: Jio's licenser also 403s any request carrying a browser Origin header (confirmed
// live), and that header can't be removed from a webview's own XHR/fetch. The CDM challenge and the licence
// response are opaque binary, so both travel as base64 over the JSON bridge.
function postBytes(payload, reply) { relay('POST', payload || {}, reply); }

module.exports = { fetchBytes: fetchBytes, postBytes: postBytes };

if (require.main === module) {
  var Service = require('webos-service');
  var service = new Service('com.vistaar.tv.webos.service');
  service.register('ping', function (message) {
    message.respond({ returnValue: true, node: process.version, platform: process.platform });
  });
  service.register('fetchBytes', function (message) { fetchBytes(message.payload, function (o) { message.respond(o); }); });
  service.register('postBytes', function (message) { postBytes(message.payload, function (o) { message.respond(o); }); });
}
