package com.askforatime.app

import com.askforatime.app.account.Account
import com.askforatime.app.api.Booking
import com.askforatime.app.api.EventType
import com.askforatime.app.api.Hours
import com.askforatime.app.api.Me
import com.askforatime.app.api.ServiceDescription
import java.time.Instant

/** The owner's three screens. Everything else is a sheet or another app. */
sealed interface Screen {
    data object Home : Screen

    data object Settings : Screen

    data class OneBooking(val token: String) : Screen
}

data class AppState(
    /** Null until the owner connects their link. */
    val account: Account? = null,
    val screen: Screen = Screen.Home,
    /** The account on my.askforatime.com, once signed in. Null for an owner key. */
    val me: Me? = null,
    /** Hours being changed and not yet saved. */
    val draft: Hours? = null,
    val service: ServiceDescription? = null,
    val bookings: List<Booking> = emptyList(),
    /** Null while Tim is still looking. */
    val nextFree: List<Instant>? = null,
    val ask: Ask? = null,
    /** Google was opened from here, and nobody is signed in yet. */
    val triedGoogle: Boolean = false,
    val busy: Boolean = false,
    /** Something went wrong, in words to show. */
    val problem: String? = null,
) {
    /** A paused or unpaid link answers nothing, so there is nothing to ask it. */
    val isResting get() = me?.takingBookings == false
    val owner get() = me?.displayName ?: service?.owner
    val canAsk get() = service != null && !isResting

    val held get() = bookings.filter { it.isHeld }
    val upcoming get() = bookings.filter { it.isUpcoming }

    fun booking(token: String) = bookings.find { it.token == token }

    /** The name of a kind of meeting, or its slug when the owner has since removed it. */
    fun titleOf(eventType: String) =
        service?.eventTypes?.find { it.name == eventType }?.title ?: eventType
}

/** The ask sheet: up to three times, and which of them to send. */
data class Ask(
    val eventType: EventType,
    val guest: String? = null,
    /** Null while Tim is still looking. */
    val times: List<Instant>? = null,
    val leftOut: Set<Instant> = emptySet(),
    val hasOthers: Boolean = false,
    val sending: Boolean = false,
    val problem: String? = null,
) {
    val chosen get() = times.orEmpty() - leftOut
    val canSend get() = chosen.isNotEmpty() && !sending
}
