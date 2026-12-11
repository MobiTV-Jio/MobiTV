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
App.register('jiotv', () => browserScreen('jio'))
App.register('freetv', () => browserScreen('free'))
App.register('hd', () => browserScreen('hd'))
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
  // A real desktop window: scale the 1920-wide canvas to the window's width (so it actually responds to resizing,
  // instead of being letterboxed to a fixed aspect ratio) and let the page scroll natively for whatever the current
  // screen's real content height turns out to be -- see the "body.desktop" rules in theme.css for the matching
  // scrollbar/cursor/overflow changes. ResizeObserver reports #app's true, untransformed box size, so multiplying
  // by k gives the wrapper the right visual height to scroll to the actual bottom of the (visually scaled) content.
  document.body.classList.add('desktop')
  const app = document.getElementById('app')!
  const wrap = document.createElement('div'); wrap.id = 'appWrap'
  app.parentElement!.insertBefore(wrap, app); wrap.appendChild(app)
  const sync = () => {
    const k = window.innerWidth / 1920
    app.style.transformOrigin = '0 0'; app.style.transform = 'scale(' + k + ')'
    wrap.style.height = (app.scrollHeight * k) + 'px'
  }
  new ResizeObserver(sync).observe(app)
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
