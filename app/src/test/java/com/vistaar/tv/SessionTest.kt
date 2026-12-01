package com.vistaar.tv

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SessionTest {
    @Test fun onlyARefusalMeansExpired() {
        assertTrue(listOf(400, 401, 403, 419).all { Api.refreshRejected(it) })
        assertFalse(listOf(200, 408, 429, 500, 503).any { Api.refreshRejected(it) })
    }

    @Test fun onlyAStreamLookup419StopsTheCheck() {
        assertTrue(Api.authFailed("Playback HTTP 419: expired"))
        assertFalse(Api.authFailed("No stream URL (code 3012: 419)"))
        assertFalse(Api.authFailed(null))
    }
}
