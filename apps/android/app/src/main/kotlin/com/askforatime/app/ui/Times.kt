package com.askforatime.app.ui

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.util.Locale

/** Writes times the way this phone does, in the phone's own zone. */
class Times(val zone: ZoneId, private val locale: Locale) {
    private val date = DateTimeFormatter.ofPattern("EEE MMM d", locale)
    private val clock = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale)

    /** A plain "09:00", as this phone writes it. */
    fun clock(time: String): String = clock.format(LocalTime.parse(time))

    fun initial(day: DayOfWeek): String = day.getDisplayName(TextStyle.NARROW_STANDALONE, locale)

    fun name(day: DayOfWeek): String = day.getDisplayName(TextStyle.FULL_STANDALONE, locale)

    fun day(at: Instant): String = date.format(at.atZone(zone))

    fun time(at: Instant): String = clock.format(at.atZone(zone))

    fun dayAndTime(at: Instant): String = day(at) + ", " + time(at)

    fun span(start: Instant, end: Instant): String = dayAndTime(start) + " to " + time(end)
}
