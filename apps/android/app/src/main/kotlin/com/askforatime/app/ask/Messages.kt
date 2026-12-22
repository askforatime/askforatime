package com.askforatime.app.ask

import com.askforatime.app.api.Booking
import com.askforatime.app.ui.Times

/** What the owner sends from their own chats and mail, in their own voice rather than Tim's. */
object Messages {
    fun invite(url: String, count: Int) =
        if (count == 1) "Does this time work for you? Tap to book it: $url"
        else "Here are $count times that work for me. Pick one and it’s booked: $url"

    fun link(url: String) = "Pick a time that suits you: $url"

    fun move(booking: Booking, times: Times) =
        "Something came up with our time on ${times.dayAndTime(booking.start)}. " +
            "Could you pick another one? ${booking.manageUrl}"
}
