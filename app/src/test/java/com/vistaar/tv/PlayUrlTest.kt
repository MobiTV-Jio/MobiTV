package com.vistaar.tv

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class PlayUrlTest {
    private fun mpdOf(url: String) = JSONObject().put("result", url).put("key", "https://license/")

    @Test fun usesHlsResultWhenItIsAModernWorkingPath() {
        val j = JSONObject().put("result", "https://cdn/bpk-tv/Some_MOB/Live/index.m3u8?x=1").put("mpd", mpdOf("https://cdn/bpk-tv/Some_MOB/WDVLive/index.mpd"))
        val play = Api.parsePlay(j)
        assertEquals("https://cdn/bpk-tv/Some_MOB/Live/index.m3u8?x=1", play.url)
        assertEquals(false, play.dash)
    }

    /** Confirmed live: Sony SAB's geturl `result` is a 404 on this old pre-"/bpk-tv/" CDN layout -- Jio never marks
     * it as a dead "/Fallback/" path like it does elsewhere, it just silently serves a broken legacy stream. */
    @Test fun fallsBackToDashForTheOldPreBpkTvCdnLayoutEvenWithoutAFallbackMarker() {
        val j = JSONObject().put("result", "https://cdn/Sony_SAB/Sony_SAB.m3u8?x=1").put("mpd", mpdOf("https://cdn/bpk-tv/Sony_SAB_MOB/WDVLive/index.mpd"))
        val play = Api.parsePlay(j)
        assertEquals("https://cdn/bpk-tv/Sony_SAB_MOB/WDVLive/index.mpd", play.url)
        assertEquals(true, play.dash)
    }

    @Test fun fallsBackToDashWhenHlsResultIsTheDeadFallbackPath() {
        val j = JSONObject().put("result", "https://cdn/bpk-tv/Star_Plus_HD_MOB/Fallback/index.m3u8?x=1")
            .put("mpd", mpdOf("https://cdn/bpk-tv/Star_Plus_HD_MOB/WDVLive/index.mpd?x=1"))
        val play = Api.parsePlay(j)
        assertEquals("https://cdn/bpk-tv/Star_Plus_HD_MOB/WDVLive/index.mpd?x=1", play.url)
        assertEquals(true, play.dash)
        assertEquals("https://license/", play.license)
    }

    @Test fun usesFallbackPathAnywayWhenNoMpdIsOffered() {
        val j = JSONObject().put("result", "https://cdn/bpk-tv/Some_MOB/Fallback/index.m3u8?x=1")
        val play = Api.parsePlay(j)
        assertEquals("https://cdn/bpk-tv/Some_MOB/Fallback/index.m3u8?x=1", play.url)
        assertEquals(false, play.dash)
    }
}
