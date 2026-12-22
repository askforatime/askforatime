package com.askforatime.app.ui

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** Writes times the way this phone does, in the phone's own zone. */
class Times(val zone: ZoneId, locale: Locale) {
    private val date = DateTimeFormatter.ofPattern("EEE MMM d", locale)
    private val clock = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale)

    fun day(at: Instant): String = date.format(at.atZone(zone))

    fun time(at: Instant): String = clock.format(at.atZone(zone))

    fun dayAndTime(at: Instant): String = day(at) + ", " + time(at)

    fun span(start: Instant, end: Instant): String = dayAndTime(start) + " to " + time(end)
}
