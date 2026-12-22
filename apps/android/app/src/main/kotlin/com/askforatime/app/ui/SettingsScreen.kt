package com.askforatime.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.askforatime.app.account.Account
import com.askforatime.app.api.ServiceDescription

@Composable
fun SettingsScreen(
    account: Account,
    service: ServiceDescription?,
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
    Card {
        Line("Your link", account.host, "Copy", onCopyLink)
        if (service != null) {
            Rule()
            Line("Time zone", service.timeZone.replace('_', ' '))
        }
    }
    if (service != null) {
        SectionLabel("Kinds of meeting")
        Card {
            service.eventTypes.forEachIndexed { index, type ->
                if (index > 0) Rule()
                Line(type.title, "${type.minutes} min", "Open", { onOpen(type.bookingPage) })
            }
        }
        SectionLabel("Assistants and agents")
        Card { Line("When an assistant books", Words.assistants(service.bookings.fromAgents)) }
    }
    if (account.isHosted) {
        QuietButton("Change these on my.askforatime.com", { onOpen(MY) }, Modifier.fillMaxWidth())
    } else {
        Text("You run this Tim, so these come from its deployment settings.", style = Brand.Small)
    }
    TextButton("Disconnect this phone", onDisconnect, Modifier.fillMaxWidth())
}

const val MY = "https://my.askforatime.com/"
