package com.askforatime.app

import com.askforatime.app.ask.Suggestions
import com.askforatime.app.ask.guestIn
import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SuggestionsTest {
    private val chicago = ZoneId.of("America/Chicago")

    private fun at(text: String) = Instant.parse(text)

    private val mon9 = at("2030-01-14T15:00:00Z")
    private val mon10 = at("2030-01-14T16:00:00Z")
    private val tue9 = at("2030-01-15T15:00:00Z")
    private val wed9 = at("2030-01-16T15:00:00Z")
    private val wed10 = at("2030-01-16T16:00:00Z")

    @Test
    fun `suggests three different days first, then the times left over`() {
        val found = Suggestions(listOf(wed10, mon10, tue9, mon9, wed9), chicago)
        assertEquals(listOf(mon9, tue9, wed9), found.page(0))
        assertEquals(listOf(mon10, wed10), found.page(1))
        assertEquals(found.page(0), found.page(2))
    }

    @Test
    fun `fills up from one day, in order, when only one is open`() {
        assertEquals(listOf(mon9, mon10), Suggestions(listOf(mon10, mon9), chicago).page(0))
    }

    @Test
    fun `counts days where the owner is`() {
        // 11 PM on Monday and 12:30 AM on Tuesday in Chicago are the same day in UTC.
        val late = at("2030-01-15T05:00:00Z")
        val early = at("2030-01-15T06:30:00Z")
        val found = Suggestions(listOf(mon9, late, early), chicago)
        assertEquals(listOf(mon9, late, early), found.page(0))
        assertEquals(2, listOf(late, early).map { it.atZone(chicago).toLocalDate() }.toSet().size)
    }

    @Test
    fun `suggests nothing when nothing is open`() {
        assertEquals(emptyList<Instant>(), Suggestions(emptyList(), chicago).page(0))
    }

    @Test
    fun `finds who was shared to Tim`() {
        assertEquals("sam@example.com", guestIn("Sam Rivera <Sam@Example.com>, 555 0100"))
        assertNull(guestIn("Lunch next week?"))
        assertNull(guestIn(null))
    }
}
