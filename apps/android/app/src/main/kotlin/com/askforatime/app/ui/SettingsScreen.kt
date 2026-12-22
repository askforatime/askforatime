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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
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
import com.askforatime.app.api.ServiceDescription
import java.time.DayOfWeek
import java.time.LocalTime

/** What a signed-in owner can change on their account. */
class HostedActions(
    val onEdit: (Hours) -> Unit,
    val onSave: () -> Unit,
    val onPause: (Boolean) -> Unit,
    val onSignOut: (device: String) -> Unit,
)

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
) = Column(
    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
) {
    HomeLink(onHome)
    Text("Settings", Modifier.semantics { heading() }, style = Brand.Heading)
    if (state.problem != null) Problem(state.problem)
    val me = state.me
    Card {
        Line("Your link", account.host, "Copy", onCopyLink)
        if (me != null) {
            Rule()
            PauseLine(me.paused, state.busy, actions.onPause)
        }
    }
    if (me != null) {
        HoursSettings(state.draft ?: me.hours, state.draft != null, state.busy, times, actions)
        PlanSettings(me.plan, times, onOpen)
        Devices(me.devices, times, actions.onSignOut)
        TextButton("Sign out", onDisconnect, Modifier.fillMaxWidth())
    } else {
        state.service?.let { Deployed(it, onOpen) }
        TextButton("Disconnect this phone", onDisconnect, Modifier.fillMaxWidth())
    }
}

@Composable
private fun PauseLine(paused: Boolean, busy: Boolean, onPause: (Boolean) -> Unit) = Row(
    Modifier
        .fillMaxWidth()
        .toggleable(!paused, !busy, Role.Switch) { onPause(!it) }
        .padding(horizontal = 16.dp, vertical = 12.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f)) {
        Text("Take bookings", style = Brand.Strong)
        Text(if (paused) "Nobody can book until you turn it back on" else "Turn off to pause your link", style = Brand.Small)
    }
    Switch(!paused, null, colors = SwitchDefaults.colors(checkedThumbColor = Brand.Yellow))
}

private val DAYS = DayOfWeek.entries.associateBy { it.name.take(3).lowercase() }
private val LENGTHS = listOf(15, 30, 45, 60)

@Composable
private fun HoursSettings(hours: Hours, changed: Boolean, busy: Boolean, times: Times, actions: HostedActions) {
    var picking by rememberSaveable { mutableStateOf<String?>(null) }
    SectionLabel("When you meet")
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(6.dp)) {
        DAYS.forEach { (day, weekday) ->
            Choice(times.initial(weekday), times.name(weekday), day in hours.days, Modifier.weight(1f)) {
                val days = if (day in hours.days) hours.days - day else hours.days + day
                actions.onEdit(hours.copy(days = DAYS.keys.filter(days::contains)))
            }
        }
    }
    Card {
        Line("From", times.clock(hours.start), "Change", { picking = "start" })
        Rule()
        Line("Until", times.clock(hours.end), "Change", { picking = "end" })
        Rule()
        val here = times.zone.id
        val useHere = { actions.onEdit(hours.copy(zone = here)) }
        Line(
            "Time zone",
            hours.zone.replace('_', ' '),
            if (hours.zone == here) null else "Use this phone’s",
            useHere.takeIf { hours.zone != here },
        )
    }
    SectionLabel("How long")
    Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
        LENGTHS.forEach { length ->
            Choice("$length min", "$length minutes", length in hours.lengths, Modifier.weight(1f)) {
                val lengths = if (length in hours.lengths) hours.lengths - length else hours.lengths + length
                actions.onEdit(hours.copy(lengths = lengths.sorted()))
            }
        }
    }
    if (changed) MainButton(if (busy) "Saving…" else "Save changes", actions.onSave, Modifier.fillMaxWidth(), !busy)
    picking?.let { which ->
        TimeDialog(if (which == "start") hours.start else hours.end, { picking = null }) { time ->
            picking = null
            actions.onEdit(if (which == "start") hours.copy(start = time) else hours.copy(end = time))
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
private fun PlanSettings(plan: Plan, times: Times, onOpen: (String) -> Unit) {
    SectionLabel("Plan")
    Card { Line(Words.plan(plan), Words.planDates(plan, times), "Open", { onOpen(Account.MY) }) }
}

@Composable
private fun Devices(devices: List<Device>, times: Times, onSignOut: (String) -> Unit) {
    SectionLabel("Signed-in phones")
    Card {
        devices.forEachIndexed { index, device ->
            if (index > 0) Rule()
            val since = "Since " + times.day(device.created)
            if (device.isThisOne) Line(device.name, "This phone · $since")
            else Line(device.name, since, "Sign out", { onSignOut(device.id) })
        }
    }
}

/** A self-hoster's settings live in their deployment, so the app only shows them. */
@Composable
private fun Deployed(service: ServiceDescription, onOpen: (String) -> Unit) {
    SectionLabel("Kinds of meeting")
    Card {
        service.eventTypes.forEachIndexed { index, type ->
            if (index > 0) Rule()
            Line(type.title, "${type.minutes} min", "Open", { onOpen(type.bookingPage) })
        }
    }
    SectionLabel("How it runs")
    Card {
        Line("Time zone", service.timeZone.replace('_', ' '))
        Rule()
        Line("When an assistant books", Words.assistants(service.bookings.fromAgents))
    }
    Text("These come from the settings you deployed Tim with.", style = Brand.Small)
}
