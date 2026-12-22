package com.askforatime.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.askforatime.app.api.Booking

/** What the owner can do with a booking outside the app: each opens another app. */
class BookingActions(
    val onMove: () -> Unit,
    val onMessage: () -> Unit,
    val onJoin: (url: String) -> Unit,
    val onCancel: () -> Unit,
)

@Composable
fun BookingScreen(
    booking: Booking,
    title: String,
    problem: String?,
    times: Times,
    actions: BookingActions,
    onHome: () -> Unit,
) {
    var cancelling by rememberSaveable { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp),
    ) {
        HomeLink(onHome)
        Details(booking, title, problem, times, actions) { cancelling = true }
    }
    if (cancelling) {
        CancelDialog(booking, times, { cancelling = false }) {
            cancelling = false
            actions.onCancel()
        }
    }
}

@Composable
private fun Details(
    booking: Booking,
    title: String,
    problem: String?,
    times: Times,
    actions: BookingActions,
    onCancel: () -> Unit,
) = Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Tim(Words.mood(booking), 64.dp)
        Column {
            Text(title, Modifier.semantics { heading() }, style = Brand.Heading.copy(lineHeight = 31.sp))
            Text(times.span(booking.start, booking.end), style = Brand.Body.copy(fontWeight = FontWeight.Bold))
        }
    }
    if (problem != null) Problem(problem)
    Card {
        Line(booking.guestEmail, trailing = "Guest")
        if (booking.additionalEmails.isNotEmpty()) {
            Rule()
            Line("Also invited", booking.additionalEmails.joinToString(", "))
        }
        booking.meetingUrl?.let { url ->
            Rule()
            Line("Where", url.removePrefix("https://"), "Join", { actions.onJoin(url) })
        }
        Rule()
        Line("Booked", Words.booked(booking).removePrefix("booked ").replaceFirstChar(Char::uppercase))
    }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (booking.status == "confirmed") {
            MainButton("Move it", actions.onMove, Modifier.fillMaxWidth())
            Text(
                "Your guest gets a link to pick another time.",
                Modifier.fillMaxWidth(),
                style = Brand.Small,
                textAlign = TextAlign.Center,
            )
        }
        QuietButton("Email the guest", actions.onMessage, Modifier.fillMaxWidth())
        if (booking.canCancel) {
            val label = if (booking.isHeld) "Let this time go" else "Cancel the meeting"
            QuietButton(label, onCancel, Modifier.fillMaxWidth(), Brand.Red)
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        SectionLabel("What happened")
        Text(Words.status(booking, times), style = Brand.Small)
    }
}

@Composable
private fun CancelDialog(booking: Booking, times: Times, onKeep: () -> Unit, onCancel: () -> Unit) = AlertDialog(
    onDismissRequest = onKeep,
    title = {
        Text(if (booking.isHeld) "Let it go?" else "Cancel it?", style = Brand.Heading.copy(fontSize = 24.sp))
    },
    text = {
        Text(
            if (booking.isHeld) "${times.dayAndTime(booking.start)} opens up for someone else."
            else "I’ll take it off both calendars and tell ${booking.guestEmail}.",
            style = Brand.Body,
        )
    },
    confirmButton = {
        TextButton(if (booking.isHeld) "Let it go" else "Cancel the meeting", onCancel)
    },
    dismissButton = { TextButton("Keep it", onKeep) },
)
