import { beginMove, Order } from './reorder'
import { Catalog } from '../catalog'
import { clear, h, icon, brandMark, fortySevenMark } from '../dom'
import { focusFirst, focused, install, setFocus, setRoot } from '../nav/focus'
import type { Action } from '../nav/keys'
import { Platform } from '../platform'
import { Store } from '../store'
import { Session } from '../api'
import { logoBox } from './widgets'

/** Bump when the disclaimer wording changes, to ask everyone again. */
export const DISCLAIMER_VERSION = 1
export const DISCLAIMER_TEXT = 'Vistaar is a media player only. It does not host, store or provide any content. Vistaar is not affiliated with any broadcaster, channel or content provider, including Jio, and does not endorse the use of illegal content sources. Free channels come from public playlists, and Jio channels appear only if you sign in with your own subscription. You are responsible for what you watch.'

export type Name = 'rename' | 'login' | 'language' | 'home' | 'jiotv' | 'freetv' | 'hd' | 'guide' | 'favs' | 'search' | 'settings' | 'playlist' | 'player' | 'disclaimer'

export interface Screen {
  el: HTMLElement
  mount?(): void
  unmount?(): void
  /** Return true if handled; otherwise the default applies (leave to Home, or the exit dialog on Home). */
  onBack?(): boolean
  onKey?(a: Action, e: KeyboardEvent): boolean
}

const factories: { [n: string]: (p: any) => Screen } = {}
let dialogEl: HTMLElement | null = null
let dialogReturn: HTMLElement | null = null
let deskBackBtn: HTMLElement | null = null
let deskSidebar: HTMLElement | null = null
// Screens with their own way back -- the header's own Home tab, or a dedicated back/Home link like Settings' or
// Playlist's -- are exactly the ones the desktop sidebar covers too (it replaces that top tab bar); the rest
// (Player, Login, Language, Rename, Disclaimer) are full-bleed takeovers and get the floating Back button instead.
const HAS_OWN_BACK = new Set<Name>(['home', 'player', 'jiotv', 'freetv', 'hd', 'favs', 'guide', 'search', 'settings', 'playlist'])
const SIDEBAR_SCREENS = new Set<Name>(['home', 'jiotv', 'freetv', 'hd', 'favs', 'guide', 'search', 'settings', 'playlist'])
const SIDEBAR_ICON: { [n: string]: string } = { home: 'home', jiotv: 'tv', freetv: 'tv', hd: 'tv', guide: 'guide', favs: 'star' }

function buildSidebar(): HTMLElement {
  const navBox = h('div', { class: 'sb-nav' })
  const pinLabel = h('div', { class: 'sb-label' }, 'Pinned channels')
  const pinBox = h('div', { class: 'sb-pins' })
  const el = h('div', { class: 'sidebar' },
    h('div', { class: 'sb-brand' }, brandMark(32), 'Vistaar'),
    navBox, pinLabel, pinBox,
    h('div', { class: 'sb-settings', f: true, onclick: () => App.go('settings') }, icon('settings', 22), 'Settings'))
  ;(el as any)._navBox = navBox; (el as any)._pinLabel = pinLabel; (el as any)._pinBox = pinBox
  return el
}

/** Re-renders the nav highlight and the pinned-channels list; cheap enough to call on every navigation. */
function refreshSidebar() {
  if (!deskSidebar) return
  const navBox = (deskSidebar as any)._navBox as HTMLElement
  const pinLabel = (deskSidebar as any)._pinLabel as HTMLElement
  const pinBox = (deskSidebar as any)._pinBox as HTMLElement
  clear(navBox)
  const items: Array<[string, Name]> = [['Search', 'search'], ...navTabs()]
  items.forEach(([label, name]) => navBox.appendChild(
    h('div', { class: 'sb-item' + (name === App.name ? ' on' : ''), f: true, onclick: () => { if (name !== App.name) App.go(name) } },
      icon(name === 'search' ? 'search' : SIDEBAR_ICON[name] || 'tv', 22), label)))
  clear(pinBox)
  const favs = Catalog.favourites().slice(0, 8)
  favs.forEach((c) => pinBox.appendChild(
    h('div', { class: 'sb-pin', f: true, onclick: () => App.go('player', { id: c.id, list: 'favs', chs: favs, from: { name: App.name, params: App.params } }) },
      logoBox(c, 28), h('span', { class: 'sb-pin-name' }, c.name))))
  pinLabel.style.display = pinBox.style.display = favs.length ? '' : 'none'
}

export const App = {
  name: '' as Name | '', params: undefined as any, screen: null as Screen | null,
  register(name: Name, f: (p: any) => Screen) { factories[name] = f },

  go(name: Name, params?: any) {
    if (this.screen && this.screen.unmount) this.screen.unmount()
    closeDialog()
    const host = document.getElementById('app')!
    clear(host)
    this.name = name; this.params = params
    const s = factories[name](params)
    this.screen = s
    host.appendChild(s.el); setRoot(s.el); setFocus(null)
    if (s.mount) s.mount()
    // Every screen that already has its own way back (the header's own Home tab, or a dedicated back/Home link
    // like Settings' or Playlist's) doesn't need the generic one too -- it would just sit on top of that one.
    if (deskBackBtn) deskBackBtn.style.display = HAS_OWN_BACK.has(name) ? 'none' : ''
    if (deskSidebar) { document.body.classList.toggle('sidebar-on', SIDEBAR_SCREENS.has(name)); refreshSidebar() }
  },

  /** The first screen to show for the current sign-in state. */
  /** [launch]: the app is starting, so it opens on the tab chosen in Settings, Startup (Back then goes to Home). */
  home(launch = false) {
    if (Store.disclaimerV < DISCLAIMER_VERSION) { this.go('disclaimer'); return }
    if (!Store.hasAccess) Store.freeOnly = true // Jio sign-in lives in Settings; there is no sign-in screen at start
    if (!Store.langsDone) this.go('language', { first: true })
    else this.go(launch ? startTab() : 'home')
  },

  back() {
    if (dialogEl) { closeDialog(); return }
    const s = this.screen
    if (s && s.onBack && s.onBack()) return
    if (this.name === 'home') exitDialog(); else if (this.name !== 'login') this.go('home')
  },

  start() {
    install({
      onBack: () => { this.back(); return true },
      onKey: (a, e) => (dialogEl ? false : !!(this.screen && this.screen.onKey && this.screen.onKey(a, e))),
    })
    if (Platform.isWindows) {
      deskBackBtn = h('div', { class: 'btn small deskback deskback-global', f: true, onclick: () => this.back() }, icon('left', 22), 'Back')
      deskBackBtn.style.display = 'none'
      document.body.appendChild(deskBackBtn)
      deskSidebar = buildSidebar()
      document.body.appendChild(deskSidebar)
    }
    splash(() => this.home(true))
  },
}

// ------------------------------------------------------------------ header
export interface Header { el: HTMLElement; update(): void; firstFocus: HTMLElement }

/** The header tabs this viewer has, in their saved order. Free-only mode has no Jio channels or guide. */
export function navTabs(): Array<[string, Name]> {
  const jio = Store.loggedIn
  const items: Array<[string, Name]> = [['Home', 'home'], ['Jio TV', 'jiotv'], ['Free TV', 'freetv'], ['HD', 'hd'], ['Guide', 'guide'], ['Favourites', 'favs']]
  return Order.arrange(items.filter((i) => jio || (i[1] !== 'jiotv' && i[1] !== 'guide')), 'tabs', (i) => i[1])
}

/** The tab to open on: the one chosen in Settings, or Home while that one isn't available (Jio TV and Guide when signed out). */
export function startTab(): Name { const t = navTabs().filter((i) => i[1] === Store.startTab)[0]; return t ? t[1] : 'home' }

export function makeHeader(active: Name): Header {
  const pill = (label: string | null, ic: string | null, to: Name) => {
    const el = h('div', { class: 'pill' + (to === active ? ' on' : '') + (ic ? ' icon' : ''), f: true, 'data-tab': to, onclick: () => { if (to !== active) App.go(to) } }, ic ? icon(ic, 24) : label)
    // Hold OK on a tab to move it with Left/Right; the search button stays first and the order is remembered.
    if (!ic) el.addEventListener('vhold', () => beginMove(el, 'x', 1, () => Order.save('tabs', Array.prototype.slice.call(nav.children, 1).map((c: HTMLElement) => c.getAttribute('data-tab') || ''))))
    return el
  }
  const nav: HTMLElement = h('div', { class: 'nav' }, pill(null, 'search', 'search'), navTabs().map((i) => pill(i[0], null, i[1])))
  const status = h('span', { class: 'status' })
  const clock = h('span', { class: 'clock' })
  const refresh = h('div', { class: 'circle', f: true, onclick: () => { Catalog.start(true); update() } }, icon('refresh', 24))
  const tick = () => { const d = new Date(); let hh = d.getHours(); const ap = hh >= 12 ? 'pm' : 'am'; hh = hh % 12 || 12; clock.textContent = hh + ':' + ('0' + d.getMinutes()).slice(-2) + ' ' + ap }
  tick(); const iv = window.setInterval(() => { if (!document.body.contains(clock)) clearInterval(iv); else tick() }, 15000)
  const update = () => {
    if (!Session.expired) expiryShown = false
    else if (!expiryShown) window.setTimeout(() => { if (Session.expired && !expiryShown && document.body.contains(clock)) askSignIn() }, 0)
    status.textContent = Catalog.scanning ? `Checking ${Catalog.scanned}/${Catalog.all.length}` : ''
    status.style.display = Catalog.scanning ? '' : 'none'
    if (Catalog.scanning) refresh.classList.add('spin'); else refresh.classList.remove('spin')
  }
  update()
  const el = h('div', { class: 'header' },
    h('div', { class: 'brand' }, brandMark(40), 'Vistaar'),
    nav,
    h('div', { class: 'hright' }, status, clock, refresh, h('div', { class: 'circle', f: true, onclick: () => App.go('settings') }, icon('settings', 24))))
  return { el, update, firstFocus: nav.children[1] as HTMLElement }
}

// ------------------------------------------------------------------ dialogs
export function closeDialog() {
  if (!dialogEl) return
  dialogEl.parentNode && dialogEl.parentNode.removeChild(dialogEl)
  dialogEl = null
  if (App.screen) setRoot(App.screen.el)
  if (dialogReturn && document.body.contains(dialogReturn)) setFocus(dialogReturn); dialogReturn = null
}

/** Modal with two buttons; the first (Cancel) has focus so a stray OK can't confirm. */
export function dialog(title: string, message: string, cancelLabel: string, okLabel: string, onOk: () => void) {
  closeDialog()
  dialogReturn = focused()
  const cancel = h('div', { class: 'btn', f: true, onclick: () => closeDialog() }, cancelLabel)
  const ok = h('div', { class: 'btn', f: true, onclick: () => { closeDialog(); onOk() } }, okLabel)
  dialogEl = h('div', { class: 'dlg-bg' }, h('div', { class: 'dlg' }, h('h3', null, title), h('p', null, message), h('div', { class: 'bs' }, cancel, ok)))
  document.getElementById('app')!.appendChild(dialogEl)
  setRoot(dialogEl); setFocus(cancel)
}

/** A short list of choices over the screen (the hold-OK menu of a favourite). Back closes it. */
export function menu(head: HTMLElement, options: Array<{ label: string; bad?: boolean; act: () => void }>) {
  closeDialog()
  dialogReturn = focused()
  const rows = options.map((o) => h('div', { class: 'btn mrow' + (o.bad ? ' bad' : ''), f: true, onclick: () => { closeDialog(); o.act() } }, o.label))
  dialogEl = h('div', { class: 'dlg-bg' }, h('div', { class: 'dlg menu' }, head, rows))
  document.getElementById('app')!.appendChild(dialogEl)
  setRoot(dialogEl); setFocus(rows[0])
}

/** The headers raise the sign-in prompt once; the player raises it each time a channel fails for this reason. */
let expiryShown = false
export function askSignIn() {
  expiryShown = true
  dialog('Session expired, sign in again', 'Jio ended this TV’s session. Sign in again to watch your Jio channels.', 'Not now', 'Sign in', () => App.go('login', { add: true }))
  setFocus(dialogEl!.querySelectorAll<HTMLElement>('.btn')[1])
}

export function exitDialog() { dialog('Exit the app?', "You'll need to reopen it to keep watching.", 'Cancel', 'Exit', () => Platform.exit()) }

export { focusFirst }

// ------------------------------------------------------------------ splash
/** The Vistaar mark for a moment, then [next]. */
function splash(next: () => void) {
  const host = document.getElementById('app')!
  clear(host)
  host.appendChild(h('div', { class: 'splash' },
    h('div', { class: 'shalo' }),
    h('div', { class: 'smark' }, brandMark(168)),
    h('div', { class: 'sname' }, 'Vistaar'),
    h('div', { class: 'sload' }, h('div', { class: 'sfill' })),
    h('div', { class: 'smaker' }, fortySevenMark(192))))
  window.setTimeout(next, 2600)
}
