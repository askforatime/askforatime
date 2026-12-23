package com.askforatime.app.ui

import com.askforatime.app.api.Booking
import com.askforatime.app.api.Hours
import com.askforatime.app.api.Plan

/** How Tim words a booking. Every screen that describes one takes its words from here. */
object Words {
    fun greeting(owner: String?) = "Hi" + firstName(owner)?.let { " $it" }.orEmpty()

    fun suits(owner: String?) = "These suit you" + firstName(owner)?.let { ", $it" }.orEmpty()

    /** A service with no owner name set calls its owner "the organizer", which is no first name. */
    private fun firstName(owner: String?) =
        owner?.takeIf { it.isNotBlank() && it != "the organizer" }?.substringBefore(' ')

    fun holder(booking: Booking) = booking.agent.ifBlank { "An assistant" }

    /** "booked by Claude", "booked in Slack". */
    fun booked(booking: Booking) = when {
        booking.agent.isNotBlank() -> "booked by " + booking.agent
        booking.channel == "web" -> "booked on the web"
        booking.channel == "slack" -> "booked in Slack"
        else -> "booked by an assistant"
    }

    fun waiting(booking: Booking, times: Times): String {
        val until = booking.confirmBy?.let { " If not, it lets go " + times.soon(it) + "." }.orEmpty()
        return booking.guestEmail + " confirms by email." + until
    }

    fun status(booking: Booking, times: Times) = when (booking.status) {
        "awaiting_confirmation" -> waiting(booking, times)
        "confirmed" -> "It’s on the calendar, and your guest has the invitation."
        "pending" -> "I’m putting it on the calendar now."
        "rescheduling" -> "I’m moving it now."
        "cancelling" -> "I’m cancelling it now."
        "cancelled" -> "This one was cancelled."
        "expired" -> "Nobody confirmed in time, so I let it go."
        else -> "Someone else took this time first."
    }

    fun mood(booking: Booking) = when (booking.status) {
        "confirmed" -> Mood.Booked
        "awaiting_confirmation" -> Mood.Asking
        "pending", "rescheduling", "cancelling" -> Mood.Checking
        else -> Mood.Gone
    }

    fun plan(plan: Plan) = when (plan.status) {
        "trialing" -> "First month"
        "active" -> "Active"
        "past_due" -> "The last payment didn’t go through"
        "canceled" -> "Ended"
        else -> "No plan yet"
    }

    fun planDates(plan: Plan, times: Times) = when {
        plan.ends != null -> "Until " + times.date(plan.ends)
        plan.renews != null -> "Renews " + times.date(plan.renews)
        else -> "On my.askforatime.com"
    }

    /** What the owner's `bookings.agents` rule means: what assistants may do, and what follows. */
    fun assistants(rule: String) = when (rule) {
        "direct" -> "Assistants book directly" to "It goes straight onto your calendar"
        "off" -> "Assistants can’t book" to "Guests book on the web"
        else -> "Assistants can hold times" to "The guest confirms by email"
    }

    /** "Weekdays 9 to 5, Pacific". */
    fun hours(hours: Hours, times: Times): String {
        val days = when (hours.days.size) {
            0 -> "No days"
            7 -> "Every day"
            else -> if (hours.days.toSet() == WEEKDAYS) "Weekdays" else times.names(hours.days).joinToString(", ")
        }
        return days + " " + times.range(hours.start, hours.end) + ", " + times.zoneName(hours.zone)
    }

    private val WEEKDAYS = setOf("mon", "tue", "wed", "thu", "fri")
}
