package com.askforatime.app.ask

import java.time.Instant
import java.time.ZoneId

/**
 * The order in which Tim suggests open times: the first one of each day, then the second of
 * each day, and so on, so three suggestions fall on three days when they can.
 */
class Suggestions(open: List<Instant>, zone: ZoneId) {
    private val ordered = open.sorted()
        .groupBy { it.atZone(zone).toLocalDate() }
        .values
        .flatMap { day -> day.withIndex() }
        .sortedWith(compareBy({ it.index }, { it.value }))
        .map { it.value }

    val pages: Int get() = (ordered.size + PAGE - 1) / PAGE

    /** Three times in calendar order. The pages repeat, so "Other times" never runs out. */
    fun page(number: Int): List<Instant> =
        if (ordered.isEmpty()) emptyList()
        else ordered.drop(number % pages * PAGE).take(PAGE).sorted()

    companion object {
        const val PAGE = 3
    }
}

private val EMAIL = Regex("[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+")

/** The first email address in something shared to Tim, or null. */
fun guestIn(text: String?): String? = text?.let { EMAIL.find(it)?.value?.lowercase() }
