const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('node:path')
const relay = require('./relay')

ipcMain.handle('relay-fetchBytes', (_e, payload) => relay.fetchBytes(payload))
ipcMain.handle('relay-postBytes', (_e, payload) => relay.postBytes(payload))

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 854,
    minHeight: 480,
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  })
  win.loadFile(path.join(__dirname, 'app', 'index.html'))
}

app.whenReady().then(createWindow)
app.on('window-all-closed', () => app.quit())
