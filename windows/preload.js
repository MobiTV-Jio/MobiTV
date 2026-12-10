// Bridges the sandboxed renderer to the relay in main.js. Platform.isWindows (web/src/platform.ts) detects this
// app purely by the presence of window.vistaarRelay -- no user-agent sniffing needed.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('vistaarRelay', {
  fetchBytes: (payload) => ipcRenderer.invoke('relay-fetchBytes', payload),
  postBytes: (payload) => ipcRenderer.invoke('relay-postBytes', payload),
})
