import { favouritesScreen } from './ui/favourites'
import { renameScreen } from './ui/rename'
import { App } from './ui/app'
import { Platform } from './platform'
import { browserScreen } from './ui/browser'
import { disclaimerScreen } from './ui/disclaimer'
import { guideScreen } from './ui/guide'
import { homeScreen } from './ui/home'
import { languageScreen } from './ui/language'
import { loginScreen } from './ui/login'
import { playerScreen } from './ui/player'
import { playlistScreen } from './ui/playlist'
import { searchScreen } from './ui/search'
import { settingsScreen } from './ui/settings'

App.register('login', loginScreen)
App.register('language', languageScreen)
App.register('home', homeScreen)
App.register('jiotv', (p) => browserScreen('jio', p))
App.register('freetv', (p) => browserScreen('free', p))
App.register('hd', (p) => browserScreen('hd', p))
App.register('guide', guideScreen)
App.register('favs', favouritesScreen)
App.register('rename', renameScreen)
App.register('search', () => searchScreen())
App.register('settings', settingsScreen)
App.register('playlist', () => playlistScreen())
App.register('player', playerScreen)
App.register('disclaimer', disclaimerScreen)

import * as Api from './api'
import { Catalog } from './catalog'
import { Engine, resolve } from './playback'
import { Free } from './free'
import { installCrashHandler } from './remotelog'
import { logoBox } from './ui/widgets'
;(window as any).__v = { Api, Catalog, Free, logoBox, resolve, Engine, App } // debugging hook (used by the emulator test scripts)

// Some real Tizen hardware ships a Chromium old enough to lack Promise.allSettled (added in Chrome 76),
// which dash.js's buffer controller calls on every segment append/abort -- without this, Jio/DRM channels
// throw there forever and never finish loading.
if (!(Promise as any).allSettled) {
  (Promise as any).allSettled = (proms: Promise<any>[]) =>
    Promise.all(proms.map((p) => p.then(
      (value) => ({ status: 'fulfilled', value }),
      (reason) => ({ status: 'rejected', reason }),
    )))
}

installCrashHandler()
Platform.init()
App.start()

if (Platform.isWindows) {
  // A real desktop window: zoom the 1920-wide canvas to the window's width, instead of a CSS `transform: scale`.
  // `zoom` makes Chromium actually relayout at the scaled size, so the document's own height, native scrollbar,
  // and mouse hit-testing all stay correct with no manual height bookkeeping -- see the "body.desktop" rules in
  // theme.css for the matching scrollbar/cursor/overflow changes.
  document.body.classList.add('desktop')
  const app = document.getElementById('app')!
  // The UI is drawn for a 1920px-wide TV viewed from across a room; mapped 1:1 onto a desktop window it reads as
  // oversized. Zooming against a wider virtual canvas (2560 instead of 1920) renders everything at 1920/2560 = 75%
  // of that TV size for the same window width, without touching any individual screen's layout.
  const DESKTOP_CANVAS = 2560
  // The persistent sidebar (app.ts) is native-sized, outside this zoom -- .screen shifts right by this much,
  // expressed back in the canvas's own (pre-zoom) units, to clear it on every screen that shows it.
  const SIDEBAR_W = 260
  const sync = () => {
    const zoom = window.innerWidth / DESKTOP_CANVAS
    ;(app.style as any).zoom = zoom
    document.documentElement.style.setProperty('--sidebar-pad', (SIDEBAR_W / zoom) + 'px')
  }
  sync(); window.addEventListener('resize', sync)
} else {
  // Fit the 1920x1080 canvas to the window (a no-op on a 1080p TV; handy when testing on a PC).
  const fit = () => {
    const app = document.getElementById('app')!
    const k = Math.min(window.innerWidth / 1920, window.innerHeight / 1080)
    app.style.transformOrigin = '0 0'; app.style.transform = k === 1 ? '' : 'scale(' + k + ')'
  }
  fit(); window.addEventListener('resize', fit)
}
