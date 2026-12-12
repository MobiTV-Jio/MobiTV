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
