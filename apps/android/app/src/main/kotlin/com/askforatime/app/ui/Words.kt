package com.askforatime.app.ui

import com.askforatime.app.api.Booking
import com.askforatime.app.api.Plan

/** How Tim words a booking. Every screen that describes one takes its words from here. */
object Words {
    /** A service with no owner name set calls its owner "the organizer", which is no first name. */
    fun greeting(owner: String?) =
        if (owner.isNullOrBlank() || owner == "the organizer") "Hi" else "Hi " + owner.substringBefore(' ')

    fun holder(booking: Booking) = booking.agent.ifBlank { "An assistant" }

    /** "booked by Claude", "booked in Slack". */
    fun booked(booking: Booking) = when {
        booking.agent.isNotBlank() -> "booked by " + booking.agent
        booking.channel == "web" -> "booked on the web"
        booking.channel == "slack" -> "booked in Slack"
        else -> "booked by an assistant"
    }

    fun waiting(booking: Booking, times: Times): String {
        val until = booking.confirmBy?.let { " If not, I let it go " + times.dayAndTime(it) + "." }.orEmpty()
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
        plan.ends != null -> "Until " + times.day(plan.ends)
        plan.renews != null -> "Renews " + times.day(plan.renews)
        else -> "On my.askforatime.com"
    }

    /** What the owner's `bookings.agents` rule means. */
    fun assistants(rule: String) = when (rule) {
        "direct" -> "They book straight onto your calendar"
        "off" -> "They can’t book"
        else -> "They hold a time, and the guest confirms by email"
    }
}
