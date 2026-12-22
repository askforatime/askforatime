package com.askforatime.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.askforatime.app.Ask
import com.askforatime.app.api.EventType
import java.time.Instant

/** Three suggested times, how long, and Send. */
@Composable
fun AskSheet(
    ask: Ask,
    types: List<EventType>,
    times: Times,
    onToggle: (Instant) -> Unit,
    onOthers: () -> Unit,
    onPick: (EventType) -> Unit,
    onSend: () -> Unit,
) = Column(
    Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(start = 18.dp, end = 18.dp, bottom = 18.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        val mood = when {
            ask.times == null -> Mood.Checking
            ask.times.isEmpty() -> Mood.Gone
            else -> Mood.Found
        }
        Tim(mood, 56.dp)
        Column {
            Text(
                when (mood) {
                    Mood.Checking -> "Let me look…"
                    Mood.Gone -> "I found nothing open"
                    else -> "These suit you"
                },
                Modifier.semantics { heading() },
                style = Brand.Heading.copy(fontSize = 20.sp, lineHeight = 24.sp),
            )
            Text(
                when {
                    mood == Mood.Gone -> "Try another kind of meeting."
                    ask.guest != null -> "For ${ask.guest}. Tap to leave one out."
                    else -> "From your calendar. Tap to leave one out."
                },
                style = Brand.Small,
            )
        }
    }
    if (ask.problem != null) Problem(ask.problem)
    ask.times.orEmpty().forEach { time ->
        TimeChoice(times.day(time) + " · " + times.time(time), time !in ask.leftOut) { onToggle(time) }
    }
    if (ask.hasOthers) TextButton("Other times", onOthers)
    Row(
        Modifier.horizontalScroll(rememberScrollState()).selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        types.forEach { type -> TypePill(label(type, types), type == ask.eventType) { onPick(type) } }
    }
    val label = when {
        ask.sending -> "Making your link…"
        ask.chosen.size == 1 -> "Send 1 time"
        else -> "Send ${ask.chosen.size} times"
    }
    if (!ask.times.isNullOrEmpty()) MainButton(label, onSend, Modifier.fillMaxWidth(), !ask.sending)
}

/** A length says enough unless two kinds of meeting share it. */
private fun label(type: EventType, all: List<EventType>) =
    if (all.count { it.minutes == type.minutes } == 1) "${type.minutes} min" else type.title

@Composable
private fun TimeChoice(label: String, included: Boolean, onToggle: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(if (included) Brand.Sky else Color.White)
            .border(if (included) 2.dp else 1.dp, if (included) Brand.Navy else Brand.Slate, shape)
            .toggleable(included, role = Role.Checkbox, onValueChange = { onToggle() })
            .heightIn(min = 48.dp)
            .padding(horizontal = 14.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val color = if (included) Brand.Navy else Brand.Slate
        Text(label, style = Brand.Strong, color = color)
        Text(if (included) "Included" else "Left out", style = Brand.Strong.copy(fontSize = 14.sp), color = color)
    }
}

@Composable
private fun TypePill(label: String, picked: Boolean, onPick: () -> Unit) = Row(
    Modifier
        .clip(CircleShape)
        .background(if (picked) Brand.Navy else Color.White)
        .border(2.dp, Brand.Navy, CircleShape)
        .selectable(picked, role = Role.RadioButton, onClick = onPick)
        .heightIn(min = 48.dp)
        .padding(horizontal = 16.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    Text(label, style = Brand.Strong.copy(fontSize = 14.sp), color = if (picked) Color.White else Brand.Navy)
}
