# Catch-up Playback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a viewer pick a past programme in the Guide and watch it from the start, on the channels Jio allows it for, with a clear path back to live and no accidental loss of place — on Android and web (webOS/Tizen).

**Architecture:** Jio's EPG already marks each programme with `isCatchupAvailable`; we start parsing it. Playback reuses the existing Seek-shaped `geturl` call with a past programme instead of the current one. The player gains a `replay` mode entered only through a new function (`tuneReplay` / web equivalent) — the existing live `tune()` is untouched and is also what exiting replay uses.

**Tech Stack:** Kotlin (Android, OkHttp, org.json, JUnit), TypeScript (web core shared by webOS/Tizen, hls.js, vitest).

**Spec:** [docs/superpowers/specs/2026-12-01-catchup-design.md](../specs/2026-12-01-catchup-design.md)

## Global Constraints

- Toast copy when catch-up isn't available: "Catch-up isn't available for this programme"
  (apostrophe style follows each platform's existing convention: straight on Android,
  curly on web — matching how the two codebases already write such strings today).
- Confirm dialog when a zap key is pressed during replay: title "Switch to live TV?",
  message "You'll leave this catch-up programme.", buttons "Cancel" / "Switch".
- The explicit "Watch Live" control exits replay with no confirmation; only the zap keys
  (Up/Down, CH+/CH-) are guarded.
- No custom seek/scrub UI, no DVR of live, no "next catch-up episode" navigation.
- `tune()` (Android) and the live tune path (web) are not modified — they stay the
  live-only path, used both for ordinary zapping and for exiting replay.
- Android/web ship in parity; the DASH/DRM gap on web is unchanged by this feature.

## Review Focus

- A programme flagged `isCatchupAvailable` at EPG-fetch time whose catch-up stream call
  still fails: must fall back to the toast + stay reachable from Watch Live, not a hard
  error dead-end.
- Free (non-Jio) channels have no programmes at all in Guide; their past-block tap
  behaviour (`p == null` → always plays live) must be unchanged by this feature.
- Rapidly pressing a zap key more than once while the confirm dialog is already open must
  not stack a second dialog or leave stale state.
- Opening Guide from a live-exited replay session, or from a still-active one, must not
  leave the player thinking it's in replay after a normal live tune.
- Moving focus across a mix of catch-up-available and catch-up-unavailable blocks in the
  same row must update the dimming, the selected-programme panel and the Watch Live target
  on every move, not just the first.

---

## Task 1 (Android): catch-up flag and stream lookup

**Files:**
- Modify: `app/src/main/java/com/vistaar/tv/Api.kt` (`Program` at line 31, `epg()` at
  line 198)
- Modify: `app/src/main/java/com/vistaar/tv/Streams.kt`
- Modify: `app/build.gradle.kts` (test dependency)

**Interfaces:**
- Produces: `Program.catchup: Boolean`; `Api.parseProgram(o: JSONObject): Program`;
  `Api.catchupUrl(ch: Channel, p: Program): Play`;
  `Streams.resolveCatchup(ch: Channel, p: Program): Streams.Resolved`

- [ ] **Step 1: Add `testImplementation("org.json:json:20231013")` to `app/build.gradle.kts`**

Plain JVM unit tests don't have `org.json` on the classpath otherwise; this lets Task 1's
test build a real `JSONObject` without Robolectric. (No existing Android test does JSON
parsing — `epg()`/`channels()` have never had one — so this is new scaffolding for this
task only.)

- [ ] **Step 2: Add `val catchup: Boolean = false` as the last parameter of `Program`**
      (`Api.kt:31`)

- [ ] **Step 3: Write the failing test `app/src/test/java/com/vistaar/tv/CatchupTest.kt`**

```kotlin
package com.vistaar.tv

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class CatchupTest {
    @Test fun parsesCatchupFlagFromEpgEntry() {
        val entry = JSONObject().put("srno", 1L).put("showname", "A").put("showtime", "090000")
            .put("startEpoch", 1_700_000_000L).put("endEpoch", 1_700_003_600L)
            .put("description", "").put("isCatchupAvailable", true)
        assertEquals(true, Api.parseProgram(entry).catchup)
        assertEquals(false, Api.parseProgram(entry.put("isCatchupAvailable", false)).catchup)
    }
}
```

This calls a function that doesn't exist yet (`Api.parseProgram`), so it fails to compile
— that's this step's "red".

- [ ] **Step 4: Run `./gradlew.bat test --tests CatchupTest` and verify it fails to compile**

- [ ] **Step 5: Extract `epg()`'s per-entry mapping into
      `internal fun parseProgram(o: JSONObject): Program` in `Api.kt`, next to `epg()`
      (`Api.kt:198`), reading `o.optBoolean("isCatchupAvailable")` into the new
      `catchup` field**

Move the existing local `ms()` helper and the `Program(...)` construction out of `epg()`'s
lambda into this function; `epg()` becomes
`(0 until (arr?.length() ?: 0)).map { parseProgram(arr!!.getJSONObject(it)) }.sortedBy { it.start }`.
Matches the existing `internal fun refreshRejected`/`authFailed` pattern used for testable
pure logic elsewhere in this file.

- [ ] **Step 6: Run `./gradlew.bat test --tests CatchupTest` and verify it passes**

- [ ] **Step 7: Add `fun catchupUrl(ch: Channel, p: Program): Play = streamUrl(ch, p)` to
      `Api` in `Api.kt`, just after `streamUrl`**

`streamUrl` already builds its `stream_type=Seek` request from whatever `Program` it's
given — nothing in it assumes "currently airing". This wrapper exists only so call sites
read as intent ("start a catch-up stream"), not as new logic.

- [ ] **Step 8: Add `fun resolveCatchup(ch: Channel, p: Program): Resolved =
      Resolved(p, null, Api.catchupUrl(ch, p), System.currentTimeMillis())` to
      `Streams` in `Streams.kt`, next to `resolve()`**

No automated test — `Streams.resolve()` itself has never had one either (both are thin,
network-calling wrappers); covered by the manual check below instead.

- [ ] **Step 9: Manual verification — confirm Jio actually serves a catch-up stream**

On the real TV (or any device signed in to the account), with a channel known to have
`isCatchupAvailable: true` on a past slot (e.g. Sony SAB, channel id 154) and a past
`Program` from today's EPG, call `Api.catchupUrl(ch, p)` (temporarily from a debug
button, or log its result in `Catalog.scan`) and confirm it returns a non-empty `Play.url`
that actually plays back the programme's content in a player, not an error or a live
simulcast. If Jio instead needs a different request shape for genuinely old programmes,
adjust `catchupUrl`'s body here before continuing — every later task depends on this
returning a real stream.

- [ ] **Step 10: Commit**

```bash
git add app/build.gradle.kts app/src/main/java/com/vistaar/tv/Api.kt app/src/main/java/com/vistaar/tv/Streams.kt app/src/test/java/com/vistaar/tv/CatchupTest.kt
git commit -m "Add catch-up flag parsing and stream lookup"
```

---

## Task 2 (Android): replay mode entry in the player

**Files:**
- Modify: `app/src/main/java/com/vistaar/tv/PlayerActivity.kt`

**Interfaces:**
- Consumes: `Program.catchup` and `Streams.resolveCatchup(ch, p)` from Task 1.
- Produces: intent extras `"replaySrno"` (Long), `"replayTitle"` (String),
  `"replayShowtime"` (String), `"replayStart"` (Long), `"replayEnd"` (Long),
  `"replayDesc"` (String) — read by this task, written by Task 4 (Guide).
  `private var replay: Program?` on `PlayerActivity`, used by Task 3.

- [ ] **Step 1: In `onCreate` (`PlayerActivity.kt:103`), after `index` is resolved and
      before the final `tune(index)` call at line 154, read the `replaySrno` extra**

```kotlin
val replaySrno = intent.getLongExtra("replaySrno", -1)
```

- [ ] **Step 2: Add `private var replay: Program? = null` alongside the other playback
      state fields (near `private var program: Program? = null` at line 86)**

- [ ] **Step 3: Implement
      `private fun tuneReplay(p: Program)` in `PlayerActivity.kt`, placed next to `tune()`**

Mirrors `tune()`'s structure (`PlayerActivity.kt:428-469`) with these differences: it
operates on `channels[index]` (no index change), sets `replay = p` and `program = p`
instead of resolving live, calls `Streams.resolveCatchup(ch, p)` instead of
`Streams.resolve(ch)`, and on failure calls `showError("Catch-up unavailable",
"${p.title} can't be played back right now. Try watching live instead.")` — the existing
error card's "Back to channels" / "Try again" buttons are the fallback the spec asks for
(every other playback failure already uses this card; a flag that said catch-up was
available but turned out wrong is still a failure, not a silent no-op). Keep the
`prefetch(index + 1)` / `prefetch(index - 1)` calls on success — they still warm live
neighbours for a fast exit.

- [ ] **Step 4: At the end of `onCreate`, replace the unconditional `tune(index)` with:**

```kotlin
if (replaySrno >= 0) tuneReplay(Program(replaySrno, intent.getStringExtra("replayTitle") ?: "",
    intent.getStringExtra("replayShowtime") ?: "", intent.getLongExtra("replayStart", 0),
    intent.getLongExtra("replayEnd", 0), intent.getStringExtra("replayDesc") ?: "", catchup = true))
else tune(index)
```

- [ ] **Step 5: In `updateLabels()` (`PlayerActivity.kt:277`), set
      `liveTag.text = if (replay != null) "CATCH UP" else "LIVE"`**

- [ ] **Step 6: In `refreshProgress()` (`PlayerActivity.kt:265`), branch on `replay`:**

When `replay != null`, compute the bar's fraction from `player.currentPosition` and
`player.duration` instead of `program!!.start`/`.end`; otherwise keep the existing
wall-clock math unchanged.

- [ ] **Step 7: Manual verification**

Build and install the debug APK. From `adb shell am start` with
`--el replaySrno <a real past srno> --es replayTitle "Test" --es replayShowtime "090000"
--el replayStart <ms> --el replayEnd <ms> --es replayDesc "" -n com.vistaar.tv/.PlayerActivity
--el id <channel id>` targeting the same catch-up-available channel verified in Task 1,
confirm: the HUD shows "CATCH UP" instead of "LIVE", the programme plays back (not a live
simulcast), and the progress bar advances with actual playback instead of jumping to
match the live schedule clock. Then repeat with a bogus `replaySrno` (one that doesn't
exist) and confirm the "Catch-up unavailable" error card appears with working "Back to
channels" / "Try again" buttons, instead of a stuck loading screen.

- [ ] **Step 8: Commit**

```bash
git add app/src/main/java/com/vistaar/tv/PlayerActivity.kt
git commit -m "Add catch-up replay entry to the player"
```

---

## Task 3 (Android): guarded exit from replay

**Files:**
- Modify: `app/src/main/java/com/vistaar/tv/PlayerActivity.kt`
- Modify: `app/src/main/java/com/vistaar/tv/Theme.kt` (new dialog helper, next to
  `askSignIn`/`confirmExit` at line ~501-510)

**Interfaces:**
- Consumes: `replay: Program?` from Task 2.
- Produces: `Activity.confirmSwitchToLive(onOk: () -> Unit)` (Theme.kt), a "Watch Live"
  HUD control.

- [ ] **Step 1: Add to `Theme.kt`, next to `confirmExit`:**

```kotlin
internal fun Activity.confirmSwitchToLive(onOk: () -> Unit) =
    confirm("Switch to live TV?", "You'll leave this catch-up programme.", "Cancel", "Switch", onOk = onOk)
```

- [ ] **Step 2: In `PlayerActivity.onKeyDown` (`PlayerActivity.kt:479`), wrap the four zap
      branches (`KEYCODE_DPAD_UP`, `KEYCODE_DPAD_DOWN`, `KEYCODE_CHANNEL_UP`,
      `KEYCODE_CHANNEL_DOWN`)**

When `replay == null`, behaviour is exactly what's there today. When `replay != null`,
each branch calls `confirmSwitchToLive { tune(<same target index as today>) }` instead of
tuning immediately (Up still means `index - 1` only after the bar is already visible, same
`wasBarVisible` gate as today — only the actual tune is deferred behind the dialog).

- [ ] **Step 3: Add a "Watch Live" HUD control next to the existing `guide` control in
      the `row` built in `buildOverlay()` (`PlayerActivity.kt:181-187`), visible only when
      `replay != null`**

```kotlin
val watchLive = control(R.drawable.ic_play, "Watch Live", "Watch live") { tune(index) }
```
Add it to the `listOf(fav, qualityBtn, audio, aspect, guide, watchLive)` row and set its
`visibility` alongside the other per-state toggles in `updateLabels()`
(`visibility = if (replay != null) View.VISIBLE else View.GONE`). No confirmation — this
is the one deliberate, unguarded way out.

- [ ] **Step 4: Confirm `tune(i)` clears replay state**

In `tune(i)` (`PlayerActivity.kt:428`), add `replay = null` where `program = null;
upcoming = null` is already set (line 441), so any live tune — whether from the zap keys,
Watch Live, or the retry/error path — always leaves replay mode.

- [ ] **Step 5: Manual verification**

From the same adb-launched catch-up session as Task 2: press Channel Up — confirm the
"Switch to live TV?" dialog appears and playback does not change yet; press Cancel —
confirm playback is untouched and the HUD tag still reads "CATCH UP"; press Channel Up
again and confirm this time — confirm it tunes to the next live channel and the tag reads
"LIVE". Repeat starting from pressing the "Watch Live" button instead — confirm it goes
straight to this channel's live feed with no dialog. Then press Channel Up twice in quick
succession while the dialog is open and confirm only one dialog is ever shown (no stack).

- [ ] **Step 6: Commit**

```bash
git add app/src/main/java/com/vistaar/tv/PlayerActivity.kt app/src/main/java/com/vistaar/tv/Theme.kt
git commit -m "Guard channel changes during catch-up with a confirm dialog"
```

---

## Task 4 (Android): Guide entry point

**Files:**
- Modify: `app/src/main/java/com/vistaar/tv/GuideActivity.kt`

**Interfaces:**
- Consumes: `Program.catchup` (Task 1), the `replay*` intent extras (Task 2), guarded exit
  (Task 3).

- [ ] **Step 1: In `GuideActivity.kt`, add a function next to `play(ch)` (line 173):**

```kotlin
private fun playCatchup(ch: Channel, p: Program) = startActivity(Intent(this, PlayerActivity::class.java)
    .putExtra("id", ch.id).putExtra("replaySrno", p.srno).putExtra("replayTitle", p.title)
    .putExtra("replayShowtime", p.showtime).putExtra("replayStart", p.start).putExtra("replayEnd", p.end)
    .putExtra("replayDesc", p.desc))
```

- [ ] **Step 2: In `blockView`'s `setOnClickListener` (`GuideActivity.kt:335`), change the
      past-programme branch:**

```kotlin
setOnClickListener {
    if (airing || p == null) play(ch)
    else if (p.catchup) playCatchup(ch, p)
    else Toast.makeText(this@GuideActivity, "Catch-up isn't available for this programme", Toast.LENGTH_SHORT).show()
}
```

(`if`/`else if`, not `when`, so the compiler smart-casts `p` to non-null in the later
branches from the first branch's `p == null` check.)

(Add `import android.widget.Toast`.) The `airing || p == null` branch is unchanged, so
free channels and the currently-airing block keep playing live exactly as today.

- [ ] **Step 3: In `blockView` (`GuideActivity.kt:314`), make a catch-up-unavailable past
      block visibly dimmer than today's plain "past" state**

Today `past` blocks use `idle = 0xFF0E1014`; add a further-dimmed colour (e.g.
`0xFF0A0B0D`, slightly darker — builder's call on the exact value) for `p != null && past
&& !p.catchup`, and use it in place of the current `past` branch only for that case.

- [ ] **Step 4: Confirm the "Watch Live" button in the selected-programme panel
      (`showSel`, `GuideActivity.kt:210-223`) is unaffected**

It already targets `play(ch)` and is shown/hidden purely by `airing`, independent of which
past block is selected — no change needed, just verify in Step 5 that selecting an
unavailable past block still leaves it visible and working as the escape hatch.

- [ ] **Step 5: Manual verification on the real TV**

Open Guide on a channel confirmed catch-up-available (Sony SAB) — pressing OK on a past
block should start catch-up playback (HUD reads "CATCH UP"). Open Guide on a channel
confirmed catch-up-unavailable (Star Plus HD, Sony Ten 1 HD) — a past block should look
visibly dimmer than the live one, pressing OK shows the toast and stays on Guide, and the
"Watch Live" button next to it still opens that channel's current live programme. Navigate
Left/Right across a mix of available and unavailable past blocks (if a tested channel has
both — otherwise use any two Jio channels side by side) and confirm the panel/dimming
updates correctly on every move, not just the first. Finally, select a block on a free
channel and confirm it behaves exactly as before (plays live immediately).

- [ ] **Step 6: Commit**

```bash
git add app/src/main/java/com/vistaar/tv/GuideActivity.kt
git commit -m "Open catch-up playback from the Guide"
```

---

## Task 5 (web): catch-up flag and stream lookup

**Files:**
- Modify: `web/src/types.ts`, `web/src/api.ts`, `web/src/playback.ts`
- Test: `web/test/catchup.test.ts`

**Interfaces:**
- Produces: `Program.catchup: boolean`; `Api.catchupUrl(ch: Channel, p: Program):
  Promise<Play>`; `resolveCatchup(ch: Channel, p: Program): Promise<Resolved>` (exported
  from `playback.ts`).

- [ ] **Step 1: Add `catchup: boolean` to the `Program` interface in `types.ts:19`**

- [ ] **Step 2: Write the failing test `web/test/catchup.test.ts`**

```typescript
import { describe, expect, it, vi, afterEach } from 'vitest'
import * as Api from '../src/api'

afterEach(() => vi.unstubAllGlobals())

describe('catch-up availability', () => {
  it('parses isCatchupAvailable per programme', async () => {
    vi.stubGlobal('fetch', async () => ({ status: 200, text: async () => JSON.stringify({ epg: [
      { srno: 1, showname: 'A', showtime: '090000', startEpoch: 1700000000, endEpoch: 1700003600, description: '', isCatchupAvailable: true },
      { srno: 2, showname: 'B', showtime: '100000', startEpoch: 1700003600, endEpoch: 1700007200, description: '', isCatchupAvailable: false },
    ] }) }))
    const result = await Api.epg('1')
    expect(result.map((p) => p.catchup)).toEqual([true, false])
  })
})
```

- [ ] **Step 3: Run `npm test -- catchup` and verify it fails**

Expected: FAIL — `catchup` is `undefined`, not `true`/`false`.

- [ ] **Step 4: In `api.ts`'s `epg()` (`api.ts:147`), add
      `catchup: !!x.isCatchupAvailable` to the mapped `Program` object**

- [ ] **Step 5: Run `npm test -- catchup` and verify it passes**

- [ ] **Step 6: Add `export function catchupUrl(ch: Channel, p: Program) { return
      streamUrl(ch, p) }` to `api.ts`, next to `streamUrl`**

Same rationale as the Android wrapper: `streamUrl` already takes any `Program`; this name
makes catch-up call sites explicit.

- [ ] **Step 7: Add to `playback.ts`, next to `resolve()`:**

```typescript
export async function resolveCatchup(ch: Channel, p: Program): Promise<Resolved> {
  return { cur: p, nxt: null, play: await Api.catchupUrl(ch, p), at: Date.now() }
}
```

- [ ] **Step 8: Commit**

```bash
git add web/src/types.ts web/src/api.ts web/src/playback.ts web/test/catchup.test.ts
git commit -m "Add catch-up flag parsing and stream lookup"
```

---

## Task 6 (web): replay mode entry in the player

**Files:**
- Modify: `web/src/ui/player.ts`

**Interfaces:**
- Consumes: `Program.catchup`, `resolveCatchup(ch, p)` from Task 5.
- Produces: `Params.replay?: Program` (new field on the existing `Params` interface,
  `player.ts:13`), a `replay: Program | null` closure variable, consumed by Task 7.

- [ ] **Step 1: Add `replay?: Program` to `interface Params` (`player.ts:13`)**

- [ ] **Step 2: Add `let replay: Program | null = p.replay || null` next to the other
      state variables (`player.ts:25`)**

- [ ] **Step 3: Implement `async function tuneReplay(pr: Program)` in `player.ts`, next
      to `tune()`**

Mirrors `tune()`'s body (`player.ts:138-160`) operating on `channels[index]`: sets
`replay = pr; program = pr`, calls `resolveCatchup(ch, pr)` instead of `resolve(ch)`, and
on failure calls `showError('Catch-up unavailable', pr.title + " can't be played back
right now. Try watching live instead.")` — same reasoning as the Android task: the
existing error card's buttons are the fallback, consistent with every other playback
failure. Keep the `prefetch` calls on success.

- [ ] **Step 4: Replace the unconditional `tune(index)` call at `player.ts:170` with:**

```typescript
if (replay) tuneReplay(replay); else tune(index)
```

- [ ] **Step 5: Show "CATCH UP" instead of "LIVE" when in replay**

`liveBadge()` (`widgets.ts:29`) returns a plain `h('span', { class: 'live' }, 'LIVE')`
with no label parameter. Capture it in a variable at `player.ts:48`
(`const live = liveBadge()`) instead of passing it inline, and in `labels()`
(`player.ts:81`) add `live.textContent = replay ? 'CATCH UP' : 'LIVE'`.

- [ ] **Step 6: In `progress()` (`player.ts:79`), branch on `replay`:**

When `replay` is set, compute the bar width from `video.currentTime` and
`video.duration` instead of `Date.now()` against `pr.start`/`pr.end`.

- [ ] **Step 7: Manual verification**

Serve the web build (`npm run build` then the existing dev preview), navigate directly to
the player route with a `replay` param set to a past, catch-up-available programme on a
verified channel (e.g. via a temporary `console.log`/breakpoint-driven call or a scratch
link in `main.ts`), and confirm: the HUD shows "CATCH UP", the programme plays back, and
the progress bar tracks actual video playback instead of jumping to match the live
schedule clock. Then repeat with a bogus `srno` and confirm the "Catch-up unavailable"
error card appears with working "Back to channels" / "Try again" buttons.

- [ ] **Step 8: Commit**

```bash
git add web/src/ui/player.ts
git commit -m "Add catch-up replay entry to the player"
```

---

## Task 7 (web): guarded exit from replay

**Files:**
- Modify: `web/src/ui/player.ts`

**Interfaces:**
- Consumes: `replay` from Task 6, `dialog()` from `app.ts`.

- [ ] **Step 1: In `onKey` (`player.ts:182`), wrap the `chUp`/`chDown`/`dir up`/`dir down`
      zap branches**

When `replay` is `null`, behaviour is unchanged. When `replay` is set, each branch calls
`dialog('Switch to live TV?', "You'll leave this catch-up programme.", 'Cancel', 'Switch',
() => tune(<same target index as today>))` (imported from `./app`) instead of tuning
immediately.

- [ ] **Step 2: Add a "Watch Live" control to the `controls` row (`player.ts:42`), shown
      only when `replay` is set**

```typescript
const watchLiveB = ctl('play', 'Watch Live', () => tune(index))
```
Toggle its visibility in `labels()` alongside the other per-state control toggles. No
confirmation — matches the Android task's "deliberate action, no dialog" rule.

- [ ] **Step 3: In `tune(i)` (`player.ts:138`), set `replay = null` where `program = null;
      upcoming = null` is already set (`player.ts:142`)**

- [ ] **Step 4: Manual verification**

Same scenario as Android Task 3: from a catch-up session, pressing a channel-change key
shows the confirm dialog without changing playback; Cancel leaves it untouched; confirming
tunes to the next live channel and the tag changes to "LIVE". The "Watch Live" button goes
straight to this channel's live feed with no dialog. Pressing a zap key twice quickly while
the dialog is open shows only one dialog.

- [ ] **Step 5: Commit**

```bash
git add web/src/ui/player.ts
git commit -m "Guard channel changes during catch-up with a confirm dialog"
```

---

## Task 8 (web): Guide entry point

**Files:**
- Modify: `web/src/ui/reorder.ts` (export the existing `toast` helper)
- Modify: `web/src/ui/guide.ts`

**Interfaces:**
- Consumes: `Program.catchup` (Task 5), `Params.replay` (Task 6), guarded exit (Task 7),
  `toast(text: string)` (now exported from `reorder.ts`).

- [ ] **Step 1: In `reorder.ts:15`, change `function toast` to `export function toast`**

- [ ] **Step 2: In `guide.ts`, import `toast` from `./reorder` and add, next to
      `play(ch)` (`guide.ts:108`):**

```typescript
function playCatchup(ch: Channel, pr: Program) { App.go('player', { id: ch.id, replay: pr, from: { name: 'guide', params: p } }) }
```

- [ ] **Step 3: In `blockEl`'s `onclick` (`guide.ts:155`), change the past-programme
      branch:**

```typescript
onclick: () => { if (airing || !pr) play(row.ch); else if (pr.catchup) playCatchup(row.ch, pr); else toast('Catch-up isn’t available for this programme') }
```

The `airing || !pr` branch is unchanged, so free channels and the live block keep working
exactly as today.

- [ ] **Step 4: In `blockEl` (`guide.ts:147`), add a further-dimmed CSS state for a past,
      catch-up-unavailable block**

Add a class (e.g. `no-catchup`) alongside the existing `past`/`air` classes when `past &&
pr && !pr.catchup`, and a rule in `web/src/theme.css` next to `.gblk.past` that dims it
further than plain `.past` (builder's call on the exact value, matching Task 4's Android
choice in spirit).

- [ ] **Step 5: Confirm `showSel`'s "Watch Live" button (`guide.ts:80-92`) is unaffected**

It already targets `play(ch)` based on `airing` alone, independent of which past block is
focused — verify in Step 6 rather than change anything.

- [ ] **Step 6: Manual verification**

Same checks as Android Task 4, run against the web build: an available past block starts
catch-up playback; an unavailable one looks visibly dimmer, shows the toast on click, and
leaves "Watch Live" working; focus moving across a mix of available/unavailable blocks
updates the panel and dimming every time; a free channel's past block still plays live
immediately.

- [ ] **Step 7: Commit**

```bash
git add web/src/ui/reorder.ts web/src/ui/guide.ts web/src/theme.css
git commit -m "Open catch-up playback from the Guide"
```
