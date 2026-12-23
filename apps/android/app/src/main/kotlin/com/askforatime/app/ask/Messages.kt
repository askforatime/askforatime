package com.askforatime.app.ask

import com.askforatime.app.api.Booking
import com.askforatime.app.ui.Times
import java.time.Instant

/** Something to send, and the name the share menu gives it. */
data class Outgoing(val text: String, val title: String)

/** Times signed into one link, ready to send. */
data class SignedTimes(val url: String, val starts: List<Instant>)

/** What the owner sends from their own chats and mail, in their own voice rather than Tim's. */
object Messages {
    fun invite(signed: SignedTimes, times: Times): Outgoing {
        val (url, starts) = signed
        val only = starts.singleOrNull()
            ?: return Outgoing(
                "Here are ${starts.size} times that work for me. Pick one and it’s booked: $url",
                "${starts.size} times: " + starts.joinToString { times.short(it) },
            )
        return Outgoing(
            "Does this time work for you? Tap to book it: $url",
            times.day(only) + " at " + times.time(only),
        )
    }

    fun link(url: String) = Outgoing("Pick a time that suits you: $url", "Your booking link")

    fun move(booking: Booking, times: Times) = Outgoing(
        "Something came up with our time on ${times.dayAndTime(booking.start)}. " +
            "Could you pick another one? ${booking.manageUrl}",
        "Move " + times.short(booking.start),
    )
}
