package com.askforatime.app

import com.askforatime.app.account.Account
import com.askforatime.app.account.AccountStore
import com.askforatime.app.api.Availability
import com.askforatime.app.api.Booking
import com.askforatime.app.api.BookingService
import com.askforatime.app.api.BookingRules
import com.askforatime.app.api.Device
import com.askforatime.app.api.EventType
import com.askforatime.app.api.HostedService
import com.askforatime.app.api.Hours
import com.askforatime.app.api.Invite
import com.askforatime.app.api.Me
import com.askforatime.app.api.Plan
import com.askforatime.app.api.ServiceDescription
import com.askforatime.app.api.ServiceException
import com.askforatime.app.api.Slot
import com.askforatime.app.api.Token
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.CompletableDeferred

val OWNER = Account("https://ivan.askforatime.com", "owner-secret")
val SIGNED_IN = Account("https://ivan.askforatime.com", "d1.owner.device.secret")

/** A calendar that lives in memory. */
class FakeService : BookingService {
    val types = listOf(
        EventType("30min", "Intro call", 30, "https://ivan.askforatime.com/30min"),
        EventType("60min", "Lunch", 60, "https://ivan.askforatime.com/60min"),
    )
    var open = listOf(
        "2030-01-15T18:30:00Z", "2030-01-15T19:00:00Z", "2030-01-16T19:00:00Z",
        "2030-01-17T16:00:00Z", "2030-01-17T16:30:00Z",
    ).map(Instant::parse)
    var booked = listOf(
        booking("held", "awaiting_confirmation", "2030-01-10T21:00:00Z", "priya@example.com", "api", "Claude"),
        booking("lunch", "confirmed", "2030-01-15T18:30:00Z", "sam@example.com", "web", type = "60min"),
        booking("review", "confirmed", "2030-01-21T21:00:00Z", "jo@example.com", "slack"),
        booking("old", "cancelled", "2030-01-22T21:00:00Z", "al@example.com", "web"),
    )
    var refusal: ServiceException? = null

    /** Holds back the open times until it completes. */
    var looking: CompletableDeferred<Unit>? = null
    val invited = mutableListOf<Triple<String, List<Instant>, String?>>()

    private fun <T> answer(value: T): T = refusal?.let { throw it } ?: value

    override suspend fun describe() =
        answer(ServiceDescription("Ivan Novak", "America/Chicago", types, BookingRules("confirm", 120)))

    override suspend fun availability(eventType: String, week: Int, zone: ZoneId): Availability {
        looking?.await()
        return answer(Availability(0, open.map(::Slot)))
    }

    override suspend fun bookings() = answer(booked)

    override suspend fun invite(eventType: String, starts: List<Instant>, guest: String?): Invite {
        invited += Triple(eventType, starts, guest)
        return answer(Invite("https://ivan.askforatime.com/i/i1.abc"))
    }

    override suspend fun cancel(token: String): Booking {
        val cancelled = answer(booked.first { it.token == token })
            .copy(status = "cancelled", meetingUrl = null, channel = "", agent = "")
        booked = booked.map { if (it.token == token) cancelled else it }
        return cancelled
    }

    private fun booking(
        token: String,
        status: String,
        start: String,
        guest: String,
        channel: String,
        agent: String = "",
        type: String = "30min",
    ): Booking {
        val at = Instant.parse(start)
        return Booking(
            token = token,
            status = status,
            eventType = type,
            start = at,
            end = at.plusSeconds(if (type == "60min") 3600 else 1800),
            guestEmail = guest,
            meetingUrl = if (status == "confirmed") "https://meet.google.com/abc-defg-hij" else null,
            confirmBy = if (status == "awaiting_confirmation") Instant.parse("2030-01-09T18:00:00Z") else null,
            manageUrl = "https://ivan.askforatime.com/manage/$token",
            channel = channel,
            agent = agent,
        )
    }
}

/** An account on my.askforatime.com that lives in memory. */
class FakeHosted : HostedService {
    var me = Me(
        link = SIGNED_IN.origin,
        displayName = "Ivan",
        email = "ivan@example.com",
        hours = Hours("America/Chicago", listOf("mon", "tue", "wed", "thu", "fri"), "09:00", "17:00", listOf(30, 60)),
        paused = false,
        takingBookings = true,
        plan = Plan("active", renews = Instant.parse("2030-12-20T18:00:00Z")),
        devices = listOf(
            Device("this", "Google Pixel 9", Instant.parse("2030-01-02T18:00:00Z"), true),
            Device("old", "Ivan’s iPhone", Instant.parse("2030-01-01T18:00:00Z")),
        ),
    )
    var refusal: ServiceException? = null
    val calls = mutableListOf<String>()

    private fun <T> answer(call: String, value: () -> T): T {
        calls += call
        refusal?.let { throw it }
        return value()
    }

    override suspend fun token(code: String, verifier: String) =
        answer("token $code $verifier") { Token(SIGNED_IN.key, SIGNED_IN.origin) }

    override suspend fun me() = answer("me") { me }

    override suspend fun update(hours: Hours) = answer("update") { me = me.copy(hours = hours); me }

    override suspend fun pause(paused: Boolean) = answer("pause $paused") {
        me = me.copy(paused = paused, takingBookings = !paused)
        me
    }

    override suspend fun signOut(device: String?) = answer("signOut $device") {
        me = me.copy(devices = me.devices.filter { it.id != device })
    }
}

class FakeStore(var saved: Account? = null) : AccountStore {
    private var verifier: String? = null

    override fun startSignIn(verifier: String) {
        this.verifier = verifier
    }

    override fun finishSignIn() = verifier.also { verifier = null }

    override fun load() = saved

    override fun save(account: Account) {
        saved = account
    }

    override fun clear() {
        saved = null
    }
}
