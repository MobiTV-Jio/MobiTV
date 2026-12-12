/** Thin platform layer: everything that differs between LG webOS, Samsung Tizen, Windows and a plain browser lives here. */
const SERVICE = 'luna://com.vistaar.tv.webos.service/'
const TIZEN_RELAY_PORT = 47583

export const Platform = {
  get isWebOS(): boolean { return /Web0S|webOS/i.test(navigator.userAgent) },
  get isTizen(): boolean { return /Tizen/i.test(navigator.userAgent) },
  /** Set by windows/preload.js (contextBridge) -- never present in a TV webview or a plain browser. */
  get isWindows(): boolean { return !!(window as any).vistaarRelay },
  /** Short name of the platform, for the About screen. */
  get name(): string { return this.isTizen ? 'Samsung Tizen' : this.isWebOS ? 'LG webOS' : this.isWindows ? 'Windows' : 'Browser' },
  /** Chromium major version, e.g. 68 on webOS 5. */
  get chromium(): number { return parseInt((/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1] || '0', 10) },
  get hasService(): boolean { return typeof (window as any).PalmServiceBridge === 'function' },
  /** Whether a native, non-webview relay (for requests Jio's servers refuse from any browser) is available at all. */
  get canRelay(): boolean { return this.hasService || this.isTizen || this.isWindows },

  /** Call the helper JS service packaged with the app (webOS), the Web Service companion (Tizen), or the Electron
   * main process (Windows) -- see webos/services/com.vistaar.tv.webos.service/service.js, tizen/service/index.js
   * and windows/relay.js. All three expose the same fetchBytes/postBytes contract; only the transport differs
   * (Luna's bridge, a loopback HTTP call, or an IPC call through the preload bridge). */
  relay(method: string, params: unknown, timeoutMs = 20000): Promise<any> {
    if (this.hasService) return this.luna(method, params, timeoutMs)
    if (this.isTizen) {
      return fetch('http://127.0.0.1:' + TIZEN_RELAY_PORT + '/' + method, { method: 'POST', body: JSON.stringify(params) }).then((r) => r.json())
    }
    if (this.isWindows) return (window as any).vistaarRelay[method](params)
    return Promise.reject(new Error('no relay available'))
  },

  /** Call the helper JS service packaged with the app. */
  luna(method: string, params: unknown, timeoutMs = 20000): Promise<any> {
    return new Promise((resolve, reject) => {
      const B = (window as any).PalmServiceBridge
      if (!B) return reject(new Error('no service bridge'))
      const bridge = new B()
      const t = setTimeout(() => reject(new Error('service call timed out')), timeoutMs)
      bridge.onservicecallback = (msg: string) => { clearTimeout(t); try { resolve(JSON.parse(msg)) } catch (e) { reject(e) } }
      bridge.call(SERVICE + method, JSON.stringify(params))
    })
  },

  /** Tizen delivers only some remote keys unless the app asks for them (Back, arrows and OK always arrive). Call once at start. */
  init() {
    const t = (window as any).tizen
    if (!t || !t.tvinputdevice) return
    ;['ChannelUp', 'ChannelDown', 'MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop'].forEach((k) => { try { t.tvinputdevice.registerKey(k) } catch { /* not available on this model */ } })
    // Starts the licence-relay Web Service (tizen/service/index.js) -- it isn't launched automatically alongside
    // the UI app, unlike webOS's Luna services. A missed/failed launch just means the relay calls later time out.
    try {
      if (t.application) {
        const pkg = t.application.getCurrentApplication().appInfo.packageId
        t.application.launchAppControl(new t.ApplicationControl('http://tizen.org/appcontrol/operation/service'), pkg + '.LicenseRelay', null, null, null)
      }
    } catch { /* not available on this model */ }
  },

  /** Leave the app (Home screen back / Exit). */
  exit() {
    const w = window as any
    try { if (w.tizen && w.tizen.application) return w.tizen.application.getCurrentApplication().exit() } catch { /* fall through */ }
    try { if (w.webOS && w.webOS.platformBack) return w.webOS.platformBack() } catch { /* fall through */ }
    try { if (w.webOSSystem && w.webOSSystem.close) return w.webOSSystem.close() } catch { /* fall through */ }
    window.close()
  },
}
