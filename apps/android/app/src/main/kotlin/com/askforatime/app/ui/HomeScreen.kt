package com.askforatime.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.askforatime.app.AppState
import com.askforatime.app.api.Booking
import java.time.Instant

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    state: AppState,
    times: Times,
    onAsk: () -> Unit,
    onSendOnly: (Instant) -> Unit,
    onShareLink: () -> Unit,
    onOpen: (Booking) -> Unit,
    onSettings: () -> Unit,
    onRefresh: () -> Unit,
    onResume: () -> Unit,
    onOpenAccount: () -> Unit,
) = PullToRefreshBox(state.busy, onRefresh, Modifier.fillMaxSize()) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Tim(Mood.Asking, 48.dp)
            Text(
                Words.greeting(state.owner),
                Modifier.weight(1f).semantics { heading() },
                style = Brand.Heading.copy(fontSize = 26.sp),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            LinkButton("Settings", onSettings)
        }
        if (state.problem != null) Problem(state.problem)
        MainButton("Ask for a time", onAsk, Modifier.fillMaxWidth(), state.canAsk, 64.dp)
        if (state.isResting) Resting(state.me?.paused == true, onResume, onOpenAccount)
        else NextFree(state.nextFree, times, onSendOnly, onShareLink)
        if (state.held.isNotEmpty()) Waiting(state.held, times, onOpen)
        if (!state.isResting) ComingUp(state, times, onOpen)
    }
}

/** The link takes no bookings, and what turns it back on. */
@Composable
private fun Resting(paused: Boolean, onResume: () -> Unit, onOpenAccount: () -> Unit) = Card(color = Brand.Cream) {
    if (paused) Line("Your link is paused", "Nobody can book until you turn it back on.", "Turn on", onResume)
    else Line("Your link needs a plan", "Start one on my.askforatime.com, and I’ll take it from there.", "Open", onOpenAccount)
}

@Composable
private fun NextFree(
    free: List<Instant>?,
    times: Times,
    onSendOnly: (Instant) -> Unit,
    onShareLink: () -> Unit,
) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    SectionLabel("Your next free times")
    if (free.isNullOrEmpty()) {
        Text(
            if (free == null) "Let me check your calendar…" else "Nothing is open in the next three weeks.",
            style = Brand.Small,
        )
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            free.forEach { time ->
                Text(
                    times.soonDay(time) + "\n" + times.time(time),
                    Modifier
                        .weight(1f)
                        .clip(CHIP)
                        .background(Color.White)
                        .border(2.dp, Brand.Navy, CHIP)
                        .clickable(role = Role.Button, onClickLabel = "send just this time") { onSendOnly(time) }
                        .heightIn(min = 48.dp)
                        .padding(10.dp),
                    style = Brand.Strong.copy(fontSize = 14.sp, lineHeight = 19.sp),
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
    val share = LinkAnnotation.Clickable("share", LINK) { onShareLink() }
    Text(
        buildAnnotatedString {
            append(if (free.isNullOrEmpty()) "You can still " else "Tap one to send just that time, or ")
            withLink(share) { append("share your link") }
            append(".")
        },
        style = Brand.Small,
    )
}

private val LINK = TextLinkStyles(SpanStyle(fontWeight = FontWeight.ExtraBold, textDecoration = TextDecoration.Underline))
private val CHIP = RoundedCornerShape(20.dp)

@Composable
private fun Waiting(held: List<Booking>, times: Times, onOpen: (Booking) -> Unit) =
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        SectionLabel("Waiting on")
        held.forEach { booking ->
            Card(color = Brand.Cream) {
                Line(
                    Words.holder(booking) + " held " + times.soonDay(booking.start) + " " + times.time(booking.start),
                    Words.waiting(booking, times),
                    onClick = { onOpen(booking) },
                )
            }
        }
    }

@Composable
private fun ComingUp(state: AppState, times: Times, onOpen: (Booking) -> Unit) = Column {
    SectionLabel("Coming up")
    if (state.upcoming.isEmpty()) {
        Text(
            if (state.nextFree == null) "One moment…" else "Nothing yet. Ask someone for a time!",
            Modifier.padding(top = 8.dp),
            style = Brand.Small,
        )
    }
    state.upcoming.forEachIndexed { index, booking ->
        if (index > 0) Rule(0.dp)
        Line(
            state.titleOf(booking.eventType) + " with " + booking.guestEmail,
            times.dayAndTime(booking.start) + " · " + Words.booked(booking),
            "›",
            { onOpen(booking) },
            0.dp,
        )
    }
}
