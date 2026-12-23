package com.askforatime.app

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.askforatime.app.account.Account
import com.askforatime.app.account.AccountStore
import com.askforatime.app.account.SignIn
import com.askforatime.app.api.BookingService
import com.askforatime.app.api.EventType
import com.askforatime.app.api.HostedService
import com.askforatime.app.api.Hours
import com.askforatime.app.api.Me
import com.askforatime.app.api.ServiceException
import com.askforatime.app.ask.SignedTimes
import com.askforatime.app.ask.Suggestions
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Holds what the screens show and runs the owner's taps against their booking service. */
class AppModel(
    private val accounts: AccountStore,
    private val connect: (Account) -> BookingService,
    private val hosted: (key: String?) -> HostedService,
    private val zone: () -> ZoneId = ZoneId::systemDefault,
) : ViewModel() {
    private val current = MutableStateFlow(AppState(account = accounts.load()))
    val state = current.asStateFlow()

    /** Invites to hand to the phone's share menu, once each. */
    private val outgoing = Channel<SignedTimes>(Channel.BUFFERED)
    val shares = outgoing.receiveAsFlow()

    private var service = current.value.account?.let(connect)
    private var mine = current.value.account?.takeIf { it.isSignedIn }?.let { hosted(it.key) }
    private var suggestions: Suggestions? = null
    private var page = 0
    private var refreshing: Job? = null
    private var looking: Job? = null
    private var acting: Job? = null

    /** Something was shared to Tim before he was ready to ask. */
    private var waitingAsk: WaitingAsk? = null

    private class WaitingAsk(val guest: String?)

    /** Starts Google sign-in and returns the page to open in the browser. */
    fun startSignIn(device: String): String {
        val verifier = SignIn.newVerifier()
        accounts.startSignIn(verifier)
        current.update { it.copy(triedGoogle = true, problem = null) }
        return SignIn.url(verifier, device)
    }

    /** The browser came back with a one-time [code]. */
    fun finishSignIn(code: String?) {
        // Without a sign-in of our own under way, the code is not for us.
        val verifier = accounts.finishSignIn() ?: return
        if (code == null || current.value.account != null) return
        current.update { it.copy(busy = true, problem = null) }
        viewModelScope.launch {
            try {
                val token = hosted(null).token(code, verifier)
                val account = Account(token.link, token.deviceKey)
                accounts.save(account)
                service = connect(account)
                mine = hosted(account.key)
                current.value = AppState(account)
                refresh()
            } catch (e: ServiceException) {
                current.update { it.copy(busy = false, problem = e.message) }
            }
        }
    }

    /** Signs in with a link and owner key, after checking that the key really is the owner's. */
    fun connect(link: String, key: String) {
        if (current.value.busy) return
        val origin = Account.originOf(link)
        if (origin == null || key.isBlank()) {
            val missing = if (origin == null) "That doesn’t look like a link." else "I need your owner key, too."
            current.update { it.copy(problem = missing) }
            return
        }
        val account = Account(origin, key.trim())
        current.update { it.copy(busy = true, problem = null) }
        viewModelScope.launch {
            try {
                val candidate = connect(account)
                val description = candidate.describe()
                // Only the owner may list bookings, so this proves the key.
                val bookings = try {
                    candidate.bookings()
                } catch (e: ServiceException) {
                    throw if (e.code == "not_found") ServiceException(WRONG_KEY) else e
                }
                accounts.save(account)
                service = candidate
                current.value = AppState(account, service = description, bookings = bookings)
                refresh()
            } catch (e: ServiceException) {
                current.update { it.copy(busy = false, problem = e.message) }
            }
        }
    }

    /** Signs this phone out. Its key stops working on the server too, when that can be reached. */
    fun disconnect() {
        mine?.let { mine ->
            viewModelScope.launch {
                try {
                    mine.signOut()
                } catch (_: ServiceException) {
                    // The key is gone from this phone, and the owner's other devices can revoke it.
                }
            }
        }
        forget()
    }

    private fun forget(problem: String? = null) {
        refreshing?.cancel()
        looking?.cancel()
        acting?.cancel()
        accounts.clear()
        service = null
        mine = null
        waitingAsk = null
        current.value = AppState(problem = problem)
    }

    fun open(screen: Screen) = current.update { it.copy(screen = screen, problem = null) }

    /** Reads the service again. Called whenever the app comes back to the front. */
    fun refresh() {
        val service = service ?: return
        if (refreshing?.isActive == true) return
        refreshing = viewModelScope.launch {
            current.update { it.copy(busy = true, problem = null) }
            try {
                mine?.let { mine ->
                    val me = mine.me()
                    current.update { it.copy(me = me) }
                    if (!me.takingBookings) {
                        current.update { it.copy(nextFree = emptyList()) }
                        return@launch
                    }
                }
                coroutineScope {
                    launch {
                        val bookings = service.bookings()
                        current.update { it.copy(bookings = bookings) }
                    }
                    val description = service.describe()
                    current.update { it.copy(service = description) }
                    startWaitingAsk()
                    val first = description.eventTypes.firstOrNull()
                    val free = first?.let { look(service, it).page(0) }.orEmpty()
                    current.update { it.copy(nextFree = free) }
                }
            } catch (e: ServiceException) {
                show(e)
            } finally {
                current.update { it.copy(busy = false) }
            }
        }
    }

    /** Shows what went wrong, unless this phone was signed out elsewhere: then it starts over. */
    private fun show(e: ServiceException) {
        if (mine != null && e.code == "unauthenticated") forget(SIGNED_OUT)
        else current.update { it.copy(problem = e.message) }
    }

    /** Opens the ask sheet, for a guest when the phone already knows who. */
    fun ask(guest: String? = null) {
        waitingAsk = WaitingAsk(guest)
        startWaitingAsk()
    }

    private fun startWaitingAsk() {
        val waiting = waitingAsk ?: return
        val first = current.value.service?.eventTypes?.firstOrNull() ?: return
        waitingAsk = null
        askFor(Ask(first, waiting.guest))
    }

    fun pickEventType(type: EventType) {
        val ask = current.value.ask ?: return
        if (type != ask.eventType) askFor(Ask(type, ask.guest))
    }

    private fun askFor(ask: Ask) {
        val service = service ?: return
        looking?.cancel()
        suggestions = null
        page = 0
        current.update { it.copy(ask = ask) }
        looking = viewModelScope.launch {
            try {
                val found = look(service, ask.eventType)
                suggestions = found
                updateAsk { it.copy(times = found.page(0), hasOthers = found.pages > 1) }
            } catch (e: ServiceException) {
                updateAsk { it.copy(times = emptyList(), problem = e.message) }
            }
        }
    }

    fun otherTimes() {
        val found = suggestions ?: return
        page += 1
        updateAsk { it.copy(times = found.page(page), leftOut = emptySet(), problem = null) }
    }

    /** Leaves a time out or puts it back. One time always stays in. */
    fun toggle(time: Instant) = updateAsk {
        val leftOut = if (time in it.leftOut) it.leftOut - time else it.leftOut + time
        if (it.times.orEmpty().all(leftOut::contains)) it else it.copy(leftOut = leftOut)
    }

    fun closeAsk() {
        looking?.cancel()
        current.update { it.copy(ask = null) }
    }

    /** Signs the chosen times into one link and hands it to the share sheet. */
    fun send() {
        val ask = current.value.ask ?: return
        val service = service ?: return
        if (!ask.canSend) return
        updateAsk { it.copy(sending = true, problem = null) }
        looking = viewModelScope.launch {
            try {
                val invite = service.invite(ask.eventType.name, ask.chosen, ask.guest)
                outgoing.send(SignedTimes(invite.url, ask.chosen))
                current.update { it.copy(ask = null) }
            } catch (e: ServiceException) {
                if (e.code == "conflict") askFor(ask.copy(times = null, leftOut = emptySet(), sending = false, problem = TAKEN))
                else updateAsk { it.copy(sending = false, problem = e.message) }
            }
        }
    }

    /** Sends one of the next free times without opening the sheet. */
    fun sendOnly(time: Instant) {
        val service = service ?: return
        val type = current.value.service?.eventTypes?.firstOrNull() ?: return
        act {
            val invite = service.invite(type.name, listOf(time), null)
            outgoing.send(SignedTimes(invite.url, listOf(time)))
        }
    }

    fun cancelBooking(token: String) {
        val service = service ?: return
        act {
            val cancelled = service.cancel(token)
            current.update { state ->
                // Only the list says how a booking came in, so that part is kept.
                state.copy(
                    bookings = state.bookings.map {
                        if (it.token == token) cancelled.copy(channel = it.channel, agent = it.agent) else it
                    },
                )
            }
        }
    }

    fun edit(hours: Hours) = current.update {
        it.copy(draft = hours.takeIf { changed -> changed != it.me?.hours }, problem = null)
    }

    fun saveHours() {
        val hours = current.value.draft ?: return
        account { it.update(hours) }
    }

    fun pause(paused: Boolean) = account { it.pause(paused) }

    fun signOut(device: String) = account {
        it.signOut(device)
        it.me()
    }

    /** Changes the account, then reads again what the change opened or closed. */
    private fun account(change: suspend (HostedService) -> Me) {
        val mine = mine ?: return
        act {
            val me = change(mine)
            current.update { it.copy(me = me, draft = it.draft.takeIf { draft -> draft != me.hours }) }
            // A refresh that started before the change would put the old answer back.
            refreshing?.cancel()
            refresh()
        }
    }

    private fun act(work: suspend () -> Unit) {
        if (acting?.isActive == true) return
        current.update { it.copy(busy = true, problem = null) }
        acting = viewModelScope.launch {
            try {
                work()
            } catch (e: ServiceException) {
                show(e)
            } finally {
                current.update { it.copy(busy = false) }
            }
        }
    }

    private fun updateAsk(change: (Ask) -> Ask) =
        current.update { state -> state.copy(ask = state.ask?.let(change)) }

    /** Open times for the next three weeks, as far as the owner's calendar goes. */
    private suspend fun look(service: BookingService, type: EventType): Suggestions {
        val open = mutableListOf<Instant>()
        var week = 0
        do {
            val listed = service.availability(type.name, week, zone())
            open += listed.slots.map { it.start }
            week += 1
        } while (week <= minOf(listed.lastWeek, WEEKS - 1))
        return Suggestions(open, zone())
    }

    companion object {
        const val WRONG_KEY = "That key doesn’t open this link. Copy your owner key again."
        const val SIGNED_OUT = "This phone was signed out. Please sign in again."
        const val TAKEN = "One of those was just taken, so I looked again."
        private const val WEEKS = 3
    }
}
