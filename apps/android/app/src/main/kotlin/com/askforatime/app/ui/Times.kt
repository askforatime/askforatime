package com.askforatime.app.ui

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

/** Writes times the way this phone does, in the phone's own zone. */
class Times(val zone: ZoneId, private val locale: Locale, private val now: () -> Instant = Instant::now) {
    private val day = DateTimeFormatter.ofPattern("EEE MMM d", locale)
    private val date = DateTimeFormatter.ofPattern("MMM d, yyyy", locale)
    private val clock = DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(locale)

    /** A plain "09:00", as this phone writes it. */
    fun clock(time: String): String = clock.format(LocalTime.parse(time))

    fun initial(day: DayOfWeek): String = day.getDisplayName(TextStyle.NARROW_STANDALONE, locale)

    fun name(day: DayOfWeek): String = day.getDisplayName(TextStyle.FULL_STANDALONE, locale)

    /** "Thu" for a day in the coming week, and "Thu Jan 10" after that. */
    fun soonDay(at: Instant): String =
        if (daysUntil(at) in 0..6) at.atZone(zone).dayOfWeek.getDisplayName(TextStyle.SHORT, locale) else day(at)

    /** "Thu 9:00 AM", or "Thu Jan 10 9:00 AM" when it is further off. */
    fun short(at: Instant): String = soonDay(at) + " " + time(at)

    /** "tomorrow at 12:00 PM". */
    fun soon(at: Instant): String = when (daysUntil(at)) {
        0L -> "today at "
        1L -> "tomorrow at "
        else -> soonDay(at) + " at "
    } + time(at)

    private fun daysUntil(at: Instant) =
        ChronoUnit.DAYS.between(now().atZone(zone).toLocalDate(), at.atZone(zone).toLocalDate())

    fun day(at: Instant): String = day.format(at.atZone(zone))

    fun date(at: Instant): String = date.format(at.atZone(zone))

    fun time(at: Instant): String = clock.format(at.atZone(zone))

    fun dayAndTime(at: Instant): String = day(at) + ", " + time(at)

    /** Days named as the service does, "mon", written short. */
    fun names(days: List<String>): List<String> = DayOfWeek.entries
        .filter { it.name.take(3).lowercase() in days }
        .map { it.getDisplayName(TextStyle.SHORT_STANDALONE, locale) }

    /** "9 to 5" where the clock has twelve hours and nobody could misread it. */
    fun range(start: String, end: String): String {
        val from = LocalTime.parse(start)
        val to = LocalTime.parse(end)
        if (!twelveHours || from.hour !in 5..11 || to.hour !in 13..22) return clock(start) + " to " + clock(end)
        return bare(from) + " to " + bare(to)
    }

    private fun bare(time: LocalTime) =
        DateTimeFormatter.ofPattern(if (time.minute == 0) "h" else "h:mm", locale).format(time)

    /** "Pacific", without the word every one of them ends in. */
    fun zoneName(zone: String): String =
        ZoneId.of(zone).getDisplayName(TextStyle.FULL, locale).removeSuffix(" Time")

    /** "Tue Dec 29, 12:30 to 1:30 PM", saying AM or PM once when both share it. */
    fun span(start: Instant, end: Instant): String {
        val from = start.atZone(zone).toLocalTime()
        val to = end.atZone(zone).toLocalTime()
        val once = twelveHours && (from.hour < 12) == (to.hour < 12)
        return day(start) + ", " + (if (once) CLOCK.format(from) else clock.format(from)) + " to " + clock.format(to)
    }

    private val twelveHours = "13" !in clock.format(LocalTime.of(13, 0))

    private companion object {
        val CLOCK: DateTimeFormatter = DateTimeFormatter.ofPattern("h:mm")
    }
}
