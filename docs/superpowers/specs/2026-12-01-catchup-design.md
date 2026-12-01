# Design: catch-up (replay) playback from the Guide

## Intent
The real JioTV app lets you "catch up" on some channels: open the guide, pick a programme
that already aired, and watch it from the start instead of only the live feed. Vistaar's
Guide shows past programmes today but does nothing when you select one. Add the ability to
actually play them back, for the channels Jio allows it on, discoverable from the Guide —
Android and web (webOS/Tizen) in parity, since every feature so far has shipped on both.

## Confirmed ground truth (pulled from the live API, not guessed)
- Jio's EPG response (`getepg/get`) carries a per-programme boolean, `isCatchupAvailable`,
  which the app does not currently parse (`Api.kt:198`, `web/src/api.ts:147`). Real samples:
  **Sony SAB** — `true` on all 48 slots checked. **Star Plus HD** and **Sony Ten 1 HD**
  (live sports) — `false` on every slot. This matches "available on some channels, not
  others" exactly, with no guesswork needed about which channels qualify.
- `Api.streamUrl()` (`Api.kt:267`) already POSTs `stream_type=Seek` with `programId`,
  `showtime`, `srno` — the same request shape catch-up needs — but today it is only ever
  called with the *currently airing* programme, as a retry trick for channels that reject a
  plain live request. Whether this same endpoint serves a full catch-up stream for an
  *older* programme is unverified. This is the first implementation task, done against the
  real account on the TV, before any UI is wired to it. If it turns out Jio needs a
  different endpoint or extra parameters for true catch-up, the plan below still holds —
  only the body of `Api.catchupUrl()` changes.

## Goals
- Picking an available past programme in Guide plays it back from its start.
- Past programmes without catch-up look visibly different (not just a dead tap) and
  explain why, with an immediate way to go live instead.
- Changing channel while watching a catch-up programme (Up/Down, CH+/-) cannot lose your
  place by accident — it asks first. Choosing "Watch Live" as an explicit action does not
  ask, since that's already a deliberate choice.

## Non-goals / anti-goals
- No custom seek/scrub bar, no binge-style "next catch-up episode" navigation inside the
  player, no DVR of live, no downloads. Player controls stay what ExoPlayer/hls.js already
  give for free (play/pause, and seeking within the loaded stream is possible but no new UI
  is built for it).
- Must not slow down or complicate the ordinary live zap path (CH+/-, Up/Down while
  watching live) — the confirmation only exists in replay mode.
- A programme the user can't actually watch must never look identical to one they can.
- Web platforms inherit the existing DASH/DRM gap (no catch-up playback on webOS/Tizen for
  channels Jio serves as encrypted DASH, same as live today) — not fixed by this feature.

## Approaches considered
1. **A "replay mode" flag on the existing player, chosen** — `tune()` (Android) / the
   player screen (web) takes an optional target `Program`. When it's a past programme, the
   player enters replay mode: the "Live" tag becomes "Catch Up", Up/Down/CH+/- show a
   confirm dialog before actually changing channel, and an explicit "Watch Live" control is
   always present and skips the dialog. Reuses the entire existing HUD, track selection,
   error card, prefetch and zap-list machinery; the only new behaviour is gating three key
   handlers behind a confirmation and swapping one label.
2. **A separate catch-up player screen** — cleaner separation on paper, but duplicates the
   HUD, quality/audio panels, error card and aspect controls for no real benefit, since
   playback is the same ExoPlayer/hls.js pipeline either way. Rejected: pure duplication.
3. **No confirmation on channel-change, just reopen Guide on request** — simplest, but
   directly contradicts the explicit ask (protect against accidental loss of place).
   Rejected.

Going with **1**.

## How it works
- **Data:** `Program` gains `catchup: Boolean` (Android `Api.kt`, web `types.ts`), filled
  from `isCatchupAvailable` in `epg()`/the web equivalent. No schema change elsewhere.
- **Api:** `Api.catchupUrl(ch, program)` — first implementation step, built and manually
  verified against the real account before the UI uses it. If `streamUrl()`'s existing
  Seek-shaped call already works for a past programme, this can just be `streamUrl(ch, p)`
  renamed/reused for this case; the design doesn't depend on which.
- **Reaching the player with a specific programme:** neither platform has a way to pass one
  programme into the player today (Guide's own live launch only passes the channel id;
  there's no `ids` zap list either). The player launch gains the programme's identity —
  `srno`, `showtime`, `title`, `start`, `end`, `desc` — as Android intent extras / a web
  route param, alongside the channel id, whenever it's opened for catch-up. This also
  answers restart behaviour for free: Android resends the original intent extras on
  process restore and the web route already works the same way as `id`, so a catch-up
  session survives a backgrounded-then-restored player exactly like a live one does — no
  new persistence needed.
- **A new entry path, not a changed `tune()`:** `tune(i)` stays exactly as it is today — it
  always resolves and plays whatever's live on a channel, and is what "switch to live"
  uses unchanged. Entering catch-up is a new sibling, `tuneReplay(ch, program)` (and a
  matching `Streams.resolveCatchup(ch, program)` beside `Streams.resolve()`), called once
  from `onCreate`/mount when the launch carries a programme, instead of the normal
  `tune(index)`. `index`/`channels` are still computed the normal way so that exiting
  replay through the usual zap keys lands correctly.
- **Guide (Android `GuideActivity.kt`, web `guide.ts`):** in `blockView`'s tap handling
  (`GuideActivity.kt:335`), a past block with `p.catchup == true` opens the player via
  `tuneReplay` instead of only calling `showSel`. A past block with `p.catchup == false`
  stays selectable (so its details still show) but visibly dimmer than a normal past
  block, and pressing OK on it shows a short toast — "Catch-up isn't available for this
  programme" — without navigating anywhere. The "Watch Live" button in the
  selected-programme panel stays visible and targets the channel's current live programme
  regardless of which past block is selected, so there's always an immediate escape hatch
  next to the explanation.
- **Player (Android `PlayerActivity.kt`, web `player.ts`):** a `replay: Program?` field,
  set only by `tuneReplay`. While set: HUD's live tag reads "Catch Up"; the progress bar
  switches from the current wall-clock math (`(now - p.start)/(p.end - p.start)`) to the
  player's actual position/duration. Up/Down and CH+/- (`onKeyDown`'s
  `KEYCODE_DPAD_UP/DOWN/CHANNEL_UP/DOWN` cases) keep their ordinary meaning — change
  channel in that direction — but first ask "Switch to live TV? You'll leave this
  catch-up programme."; confirming runs the exact same `tune(index ± 1)` a live zap would,
  which also clears `replay`. A new "Watch Live" HUD control is the one way to leave
  catch-up without changing channel: it calls `tune(index)` (this channel, now live) with
  no confirmation, since pressing a dedicated button is already a deliberate choice — only
  the zap keys need the guard against accidental presses.
- Guide's own "Watch Live" button and the player's "Guide" button both continue to work
  unchanged; opening Guide from a catch-up player session behaves exactly like opening it
  from live.

## Left to the builder
- Exact copy for the toast and the confirm dialog.
- Precise visual weight of the "no catch-up" dimming versus today's plain "past" dimming
  (should read as a third, more muted state).
- Whether the progress bar needs any visual marker distinguishing "Catch Up" from "Live"
  beyond the HUD tag text (builder's call, consistent with existing style).
