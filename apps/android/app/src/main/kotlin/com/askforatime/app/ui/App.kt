package com.askforatime.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.askforatime.app.AppModel
import com.askforatime.app.Screen
import com.askforatime.app.account.Account
import com.askforatime.app.ask.Messages
import com.askforatime.app.ask.Outgoing

/** Other apps this one hands over to. */
interface Phone {
    /** Opens Google sign-in in the browser, which comes back to the app. */
    fun signIn()

    /**
     * Opens it in a private tab that knows none of the phone's Google accounts. Null when no
     * browser here has one.
     */
    val signInPrivately: (() -> Unit)?

    fun share(outgoing: Outgoing)

    fun open(url: String)

    fun email(address: String)

    fun copy(text: String)
}

@Composable
fun App(model: AppModel, phone: Phone, times: Times) {
    val state by model.state.collectAsStateWithLifecycle()
    LaunchedEffect(model, phone, times) { model.shares.collect { phone.share(Messages.invite(it, times)) } }
    LifecycleResumeEffect(model) {
        model.refresh()
        onPauseOrDispose {}
    }
    val home = { model.open(Screen.Home) }
    Box(Modifier.fillMaxSize().background(Brand.Sky).safeDrawingPadding()) {
        val account = state.account
        if (account == null) {
            WelcomeScreen(
                state.busy,
                state.problem,
                phone::signIn,
                phone.signInPrivately.takeIf { state.triedGoogle },
                model::connect,
            )
            return@Box
        }
        if (state.screen != Screen.Home) Back(home)
        when (val screen = state.screen) {
            Screen.Home -> HomeScreen(
                state,
                times,
                onAsk = { model.ask() },
                onSendOnly = model::sendOnly,
                onShareLink = { phone.share(Messages.link(account.origin)) },
                onOpen = { model.open(Screen.OneBooking(it.token)) },
                onSettings = { model.open(Screen.Settings) },
                onRefresh = model::refresh,
                onResume = { model.pause(false) },
                onOpenAccount = { phone.open(Account.MY) },
            )
            Screen.Settings -> SettingsScreen(
                account,
                state,
                times,
                HostedActions(model::edit, model::saveHours, model::pause, model::signOut),
                onCopyLink = { phone.copy(account.origin) },
                onOpen = phone::open,
                onDisconnect = model::disconnect,
                onHome = home,
            )
            is Screen.OneBooking -> {
                val booking = state.booking(screen.token)
                // It has started since, so it left the list.
                if (booking == null) LaunchedEffect(screen) { home() }
                else BookingScreen(
                    booking,
                    state.titleOf(booking.eventType),
                    state.problem,
                    times,
                    BookingActions(
                        onMove = { phone.share(Messages.move(booking, times)) },
                        onMessage = { phone.email(booking.guestEmail) },
                        onJoin = phone::open,
                        onCancel = { model.cancelBooking(booking.token) },
                    ),
                    home,
                )
            }
        }
    }
    state.ask?.let { ask ->
        Sheet(model::closeAsk) {
            AskSheet(
                ask,
                state.owner,
                state.service?.eventTypes.orEmpty(),
                times,
                model::toggle,
                model::otherTimes,
                model::pickEventType,
                model::send,
            )
        }
    }
}
