package com.askforatime.app

import com.askforatime.app.ui.Times
import java.time.Instant
import java.time.ZoneId
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Test

class TimesTest {
    private val noon = Instant.parse("2030-01-08T18:00:00Z")
    private fun times(locale: Locale = Locale.US) = Times(ZoneId.of("America/Chicago"), locale) { noon }

    private fun String.plain() = replace('\u202f', ' ')

    @Test
    fun `names a day in the coming week by its weekday alone`() {
        assertEquals("Mon", times().soonDay(Instant.parse("2030-01-14T18:00:00Z")))
        assertEquals("Tue Jan 15", times().soonDay(Instant.parse("2030-01-15T18:00:00Z")))
        assertEquals("Mon Jan 7", times().soonDay(Instant.parse("2030-01-07T18:00:00Z")))
    }

    @Test
    fun `says today and tomorrow by the phone's own midnight`() {
        assertEquals("today at 11:30 PM", times().soon(Instant.parse("2030-01-09T05:30:00Z")).plain())
        assertEquals("tomorrow at 12:00 PM", times().soon(Instant.parse("2030-01-09T18:00:00Z")).plain())
        assertEquals("Thu at 12:00 PM", times().soon(Instant.parse("2030-01-10T18:00:00Z")).plain())
    }

    @Test
    fun `shortens hours only when nobody could misread them`() {
        assertEquals("9 to 5", times().range("09:00", "17:00"))
        assertEquals("8:30 to 4", times().range("08:30", "16:00"))
        assertEquals("9:00 AM to 12:00 PM", times().range("09:00", "12:00").plain())
        assertEquals("09:00 to 17:00", times(Locale.UK).range("09:00", "17:00"))
    }

    @Test
    fun `says AM or PM once when both ends share it`() {
        val start = Instant.parse("2030-01-15T18:30:00Z")
        assertEquals("Tue Jan 15, 12:30 to 1:30 PM", times().span(start, start.plusSeconds(3600)).plain())
        val morning = start.minusSeconds(3600)
        assertEquals("Tue Jan 15, 11:30 AM to 12:30 PM", times().span(morning, start).plain())
    }

    @Test
    fun `names a zone the way people do`() {
        assertEquals("Pacific", times().zoneName("America/Los_Angeles"))
        assertEquals("Central European", times().zoneName("Europe/Paris"))
    }
}
