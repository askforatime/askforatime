package com.askforatime.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.askforatime.app.AppState
import com.askforatime.app.account.Account
import com.askforatime.app.api.Device
import com.askforatime.app.api.Hours
import com.askforatime.app.api.Plan
import java.time.DayOfWeek
import java.time.LocalTime

/** What a signed-in owner can change on their account. */
class HostedActions(
    val onEdit: (Hours) -> Unit,
    val onSave: () -> Unit,
    val onPause: (Boolean) -> Unit,
    val onSignOut: (device: String) -> Unit,
)

private enum class Editing { Hours, Kinds }

@Composable
fun SettingsScreen(
    account: Account,
    state: AppState,
    times: Times,
    actions: HostedActions,
    onCopyLink: () -> Unit,
    onOpen: (url: String) -> Unit,
    onDisconnect: () -> Unit,
    onHome: () -> Unit,
) {
    var editing by rememberSaveable { mutableStateOf<Editing?>(null) }
    val me = state.me
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp),
    ) {
        HomeLink(onHome)
        Text("Settings", Modifier.padding(bottom = 10.dp).semantics { heading() }, style = Brand.Heading.copy(fontSize = 30.sp, lineHeight = 34.sp))
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (state.problem != null && editing == null) Problem(state.problem)
            Card {
                Line("Your link", account.host, "Copy", onCopyLink)
                Rule()
                if (me != null) {
                    Line("Hours", Words.hours(me.hours, times), "›", { editing = Editing.Hours })
                    Rule()
                    val kinds = me.hours.lengths.joinToString(" · ") { "$it min" }
                    Line("Kinds of meeting", kinds, "›", { editing = Editing.Kinds })
                    Rule()
                    Line("Calendar", "Google · " + me.email)
                } else {
                    Line("Time zone", state.service?.let { times.zoneName(it.timeZone) } ?: "…")
                    Rule()
                    Line("Kinds of meeting", state.service?.eventTypes.orEmpty().joinToString(" · ") { it.title })
                }
            }
            state.service?.let { service ->
                SectionLabel("Assistants and agents", Modifier.padding(top = 6.dp))
                val (may, then) = Words.assistants(service.bookings.fromAgents)
                Card { Line(may, then) }
            }
            if (me != null) {
                SectionLabel("Plan", Modifier.padding(top = 6.dp))
                Card {
                    Line(Words.plan(me.plan), Words.planDates(me.plan, times), "›", { onOpen(Account.MY) })
                    Rule()
                    PauseLine(me.paused, state.busy, actions.onPause)
                }
                Devices(me.devices, times, actions.onSignOut)
                LinkButton("More on my.askforatime.com", { onOpen(Account.MY) }, Modifier.fillMaxWidth())
                LinkButton("Sign out", onDisconnect, Modifier.fillMaxWidth())
            } else {
                Text("These come from the settings you deployed Tim with.", style = Brand.Small)
                LinkButton("Disconnect this phone", onDisconnect, Modifier.fillMaxWidth())
            }
        }
    }
    if (me != null) editing?.let { what ->
        EditSheet(what, state.draft ?: me.hours, state, times, actions) {
            // Closing without saving keeps what is saved.
            actions.onEdit(me.hours)
            editing = null
        }
    }
}

@Composable
private fun PauseLine(paused: Boolean, busy: Boolean, onPause: (Boolean) -> Unit) = Row(
    Modifier
        .fillMaxWidth()
        .toggleable(paused, !busy, Role.Switch, onValueChange = onPause)
        .padding(horizontal = 16.dp, vertical = 12.dp),
    horizontalArrangement = Arrangement.spacedBy(12.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text("Pause my link", style = Brand.Strong)
        Text("Nobody can book until you turn it back on", style = Brand.Small)
    }
    Toggle(paused)
}

/** Tim's switch: a yellow thumb that never changes size. */
@Composable
private fun Toggle(on: Boolean) = Box(
    Modifier.size(50.dp, 30.dp).clip(CircleShape).background(if (on) Brand.Navy else OFF).padding(3.dp),
    contentAlignment = if (on) Alignment.CenterEnd else Alignment.CenterStart,
) {
    Box(Modifier.size(24.dp).background(Brand.Yellow, CircleShape))
}

private val OFF = Color(0xFFC9D3DE)

/** Changes hours or lengths. It closes itself once they are saved. */
@Composable
private fun EditSheet(
    what: Editing,
    hours: Hours,
    state: AppState,
    times: Times,
    actions: HostedActions,
    onClose: () -> Unit,
) = Sheet(onClose) {
    var saving by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(saving, state.busy) {
        if (saving && !state.busy) {
            saving = false
            if (state.draft == null) onClose()
        }
    }
    SheetTitle(if (what == Editing.Hours) "When you meet" else "Kinds of meeting")
    if (state.problem != null) Problem(state.problem)
    if (what == Editing.Hours) HoursChoices(hours, times, actions.onEdit) else LengthChoices(hours, actions.onEdit)
    val save = {
        saving = true
        actions.onSave()
    }
    MainButton(if (saving) "Saving…" else "Save", save, Modifier.fillMaxWidth(), state.draft != null && !state.busy)
}

private val DAYS = DayOfWeek.entries.associateBy { it.name.take(3).lowercase() }
private val LENGTHS = listOf(15, 30, 45, 60)

@Composable
private fun HoursChoices(hours: Hours, times: Times, onEdit: (Hours) -> Unit) {
    var picking by rememberSaveable { mutableStateOf<String?>(null) }
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
        DAYS.forEach { (day, weekday) ->
            Choice(times.initial(weekday), times.name(weekday), day in hours.days, Modifier.weight(1f)) {
                val days = if (day in hours.days) hours.days - day else hours.days + day
                onEdit(hours.copy(days = DAYS.keys.filter(days::contains)))
            }
        }
    }
    Card {
        Line("From", times.clock(hours.start), "Change", { picking = "start" })
        Rule()
        Line("Until", times.clock(hours.end), "Change", { picking = "end" })
        Rule()
        val here = times.zone.id
        val useHere = { onEdit(hours.copy(zone = here)) }
        Line(
            "Time zone",
            times.zoneName(hours.zone),
            if (hours.zone == here) null else "Use this phone’s",
            useHere.takeIf { hours.zone != here },
        )
    }
    picking?.let { which ->
        TimeDialog(if (which == "start") hours.start else hours.end, { picking = null }) { time ->
            picking = null
            onEdit(if (which == "start") hours.copy(start = time) else hours.copy(end = time))
        }
    }
}

@Composable
private fun LengthChoices(hours: Hours, onEdit: (Hours) -> Unit) {
    Text("How long can people book you for?", style = Brand.Small)
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
        LENGTHS.forEach { length ->
            Choice("$length min", "$length minutes", length in hours.lengths, Modifier.weight(1f)) {
                val lengths = if (length in hours.lengths) hours.lengths - length else hours.lengths + length
                onEdit(hours.copy(lengths = lengths.sorted()))
            }
        }
    }
}

@Composable
private fun Choice(label: String, spoken: String, picked: Boolean, modifier: Modifier, onToggle: () -> Unit) = Box(
    modifier
        .clip(CircleShape)
        .background(if (picked) Brand.Navy else Color.White)
        .border(2.dp, Brand.Navy, CircleShape)
        .toggleable(picked, role = Role.Checkbox) { onToggle() }
        .heightIn(min = 48.dp)
        .semantics { contentDescription = spoken },
    contentAlignment = Alignment.Center,
) {
    Text(label, style = Brand.Strong.copy(fontSize = 14.sp), color = if (picked) Color.White else Brand.Navy)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TimeDialog(time: String, onClose: () -> Unit, onPick: (String) -> Unit) {
    val at = LocalTime.parse(time)
    val state = rememberTimePickerState(at.hour, at.minute)
    AlertDialog(
        onDismissRequest = onClose,
        text = { TimePicker(state) },
        confirmButton = { TextButton("Set", { onPick(LocalTime.of(state.hour, state.minute).toString()) }) },
        dismissButton = { TextButton("Keep it", onClose) },
    )
}

@Composable
private fun Devices(devices: List<Device>, times: Times, onSignOut: (String) -> Unit) {
    SectionLabel("Signed-in phones", Modifier.padding(top = 6.dp))
    Card {
        devices.forEachIndexed { index, device ->
            if (index > 0) Rule()
            val since = "Since " + times.day(device.created)
            if (device.isThisOne) Line(device.name, "This phone · $since")
            else Line(device.name, since, "Sign out", { onSignOut(device.id) })
        }
    }
}
