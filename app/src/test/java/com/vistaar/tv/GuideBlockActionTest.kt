package com.vistaar.tv

import org.junit.Assert.assertEquals
import org.junit.Test

class GuideBlockActionTest {
    private val catchup = Program(1, "A", "090000", 0, 1, "", catchup = true)
    private val noCatchup = Program(1, "A", "090000", 0, 1, "", catchup = false)

    @Test fun playsLiveForTheAiringBlockOrNoProgramme() {
        assertEquals(BlockAction.LIVE, blockAction(catchup, airing = true, past = false))
        assertEquals(BlockAction.LIVE, blockAction(null, airing = false, past = false))
    }

    @Test fun onlySelectsAFutureProgramme_evenOneFlaggedCatchupAvailable() {
        assertEquals(BlockAction.SELECT, blockAction(catchup, airing = false, past = false))
        assertEquals(BlockAction.SELECT, blockAction(noCatchup, airing = false, past = false))
    }

    @Test fun playsCatchupForAPastCatchupAvailableProgramme() {
        assertEquals(BlockAction.CATCHUP, blockAction(catchup, airing = false, past = true))
    }

    @Test fun isUnavailableForAPastProgrammeWithoutCatchup() {
        assertEquals(BlockAction.UNAVAILABLE, blockAction(noCatchup, airing = false, past = true))
    }
}
