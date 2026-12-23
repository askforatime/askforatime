package com.askforatime.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.askforatime.app.Ask
import com.askforatime.app.api.EventType
import com.askforatime.app.ask.Suggestions
import java.time.Instant

/** Three suggested times, how long, and Send. */
@Composable
fun AskSheet(
    ask: Ask,
    owner: String?,
    types: List<EventType>,
    times: Times,
    onToggle: (Instant) -> Unit,
    onOthers: () -> Unit,
    onPick: (EventType) -> Unit,
    onSend: () -> Unit,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        val mood = when {
            ask.times == null -> Mood.Checking
            ask.times.isEmpty() -> Mood.Gone
            else -> Mood.Found
        }
        Tim(mood, 56.dp)
        Column {
            SheetTitle(
                when (mood) {
                    Mood.Checking -> "Let me look…"
                    Mood.Gone -> "I found nothing open"
                    else -> Words.suits(owner)
                },
            )
            Text(
                when {
                    mood == Mood.Gone -> "Try another kind of meeting."
                    ask.guest != null -> "For ${ask.guest}. Tap to leave one out."
                    else -> "From your calendars. Tap to leave one out."
                },
                style = Brand.Small.copy(fontSize = 13.sp, lineHeight = 18.sp),
            )
        }
    }
    if (ask.problem != null) Problem(ask.problem)
    // While Tim looks, blank rows hold the sheet at the height it will have.
    if (ask.times == null) Column(Modifier.clearAndSetSemantics {}, Arrangement.spacedBy(8.dp)) {
        repeat(Suggestions.PAGE) { Box(Modifier.fillMaxWidth().height(48.dp).background(Brand.Sky, ROW)) }
    }
    if (!ask.times.isNullOrEmpty()) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        ask.times.forEach { time ->
            TimeChoice(times.day(time) + " · " + times.time(time), time !in ask.leftOut) { onToggle(time) }
        }
    }
    if (ask.times == null) Spacer(Modifier.height(48.dp)) else if (ask.hasOthers) LinkButton("Other times", onOthers)
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier.weight(1f).horizontalScroll(rememberScrollState()).selectableGroup(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            types.forEach { type -> TypePill(label(type, types), type == ask.eventType) { onPick(type) } }
        }
        val label = when {
            ask.times == null -> "Send"
            ask.sending -> "Sending…"
            else -> "Send ${ask.chosen.size}"
        }
        if (ask.times?.isEmpty() != true) MainButton(label, onSend, enabled = ask.canSend, height = 48.dp)
    }
}

/** A length says enough unless two kinds of meeting share it. */
private fun label(type: EventType, all: List<EventType>) =
    if (all.count { it.minutes == type.minutes } == 1) "${type.minutes} min" else type.title

@Composable
private fun TimeChoice(label: String, included: Boolean, onToggle: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(ROW)
            .background(if (included) Brand.Sky else Color.White)
            .then(if (included) Modifier.border(2.dp, Brand.Navy, ROW) else Modifier.dashed())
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

private val ROW = RoundedCornerShape(14.dp)

private fun Modifier.dashed() = drawBehind {
    val line = 2.dp.toPx()
    val dash = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx()))
    val inside = Size(size.width - line, size.height - line)
    drawRoundRect(Brand.Navy, Offset(line / 2, line / 2), inside, CornerRadius(13.dp.toPx()), Stroke(line, pathEffect = dash))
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
