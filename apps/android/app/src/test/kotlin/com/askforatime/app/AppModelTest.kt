package com.askforatime.app

import com.askforatime.app.account.SignIn
import com.askforatime.app.api.BookingService
import com.askforatime.app.api.JsonClient
import com.askforatime.app.api.ServiceException
import com.askforatime.app.ask.SignedTimes
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AppModelTest {
    private val service = FakeService()
    private val hosted = FakeHosted()
    private val store = FakeStore(OWNER)

    @Before
    fun main() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun reset() = Dispatchers.resetMain()

    private fun model() = AppModel(store, { service }, { hosted }) { ZoneId.of("America/Chicago") }

    private val AppModel.now get() = state.value

    @Test
    fun `connects with a link and key, and remembers them`() {
        store.saved = null
        val model = model()
        model.connect("ivan", " owner-secret ")
        assertEquals(OWNER, store.saved)
        assertEquals(3, model.now.nextFree!!.size)
        assertEquals(listOf("held"), model.now.held.map { it.token })
        assertEquals(listOf("lunch", "review"), model.now.upcoming.map { it.token })
    }

    @Test
    fun `a wrong key is refused and not saved`() {
        store.saved = null
        val model = AppModel(store, {
            object : BookingService by service {
                override suspend fun bookings() = throw ServiceException("Unknown operation.", "not_found")
            }
        }, { hosted })
        model.connect("ivan", "guess")
        assertEquals(AppModel.WRONG_KEY, model.now.problem)
        assertNull(model.now.account)
        assertNull(store.saved)
    }

    @Test
    fun `sends the times that were left in, as one link`() = runTest {
        val model = model()
        model.refresh()
        model.ask("sam@example.com")
        val times = model.now.ask!!.times!!
        model.toggle(times[1])
        model.send()
        assertEquals(Triple("30min", listOf(times[0], times[2]), "sam@example.com"), service.invited.single())
        assertEquals(SignedTimes("https://ivan.askforatime.com/i/i1.abc", listOf(times[0], times[2])), model.shares.first())
        assertNull(model.now.ask)
    }

    @Test
    fun `never lets every time be left out`() {
        val model = model()
        model.refresh()
        model.ask()
        model.now.ask!!.times!!.forEach(model::toggle)
        assertEquals(1, model.now.ask!!.chosen.size)
    }

    @Test
    fun `offers other times, and starts over for another kind of meeting`() {
        val model = model()
        model.refresh()
        model.ask("sam@example.com")
        val first = model.now.ask!!.times
        model.otherTimes()
        assertEquals(2, model.now.ask!!.times!!.size)
        model.pickEventType(service.types[1])
        assertEquals("60min", model.now.ask!!.eventType.name)
        assertEquals("sam@example.com", model.now.ask!!.guest)
        assertEquals(first, model.now.ask!!.times)
    }

    @Test
    fun `looks again when a time was just taken`() {
        val taken = ServiceException("Choose times that are open.", "conflict")
        val model = AppModel(store, {
            object : BookingService by service {
                override suspend fun invite(eventType: String, starts: List<Instant>, guest: String?) = throw taken
            }
        }, { hosted }) { ZoneId.of("America/Chicago") }
        model.refresh()
        model.ask()
        service.open = service.open.drop(1)
        model.send()
        assertEquals(AppModel.TAKEN, model.now.ask!!.problem)
        assertEquals(service.open.first(), model.now.ask!!.times!!.first())
    }

    @Test
    fun `asks for whoever was shared before the calendar was read`() {
        val model = model()
        model.ask("sam@example.com")
        assertNull(model.now.ask)
        model.refresh()
        assertEquals("sam@example.com", model.now.ask!!.guest)
    }

    @Test
    fun `cancels a booking and keeps how it was booked`() {
        val model = model()
        model.refresh()
        model.cancelBooking("held")
        val cancelled = model.now.booking("held")!!
        assertEquals("cancelled", cancelled.status)
        assertEquals("Claude", cancelled.agent)
        assertTrue(model.now.held.isEmpty())
    }

    @Test
    fun `keeps what it knew when the calendar can't be reached`() {
        val model = model()
        model.refresh()
        service.refusal = ServiceException(JsonClient.UNREACHABLE)
        model.refresh()
        assertEquals(JsonClient.UNREACHABLE, model.now.problem)
        assertEquals(2, model.now.upcoming.size)
    }

    @Test
    fun `signs in with Google and keeps this phone's own key`() {
        store.saved = null
        val model = model()
        val page = model.startSignIn("Google Pixel 9")
        assertTrue(page.startsWith("https://my.askforatime.com/app/signin?device=Google+Pixel+9&challenge="))
        model.finishSignIn("one-time")
        val verifier = hosted.calls.first().removePrefix("token one-time ")
        assertTrue(page.endsWith(SignIn.challenge(verifier)))
        assertEquals(SIGNED_IN, store.saved)
        assertEquals("ivan@example.com", model.now.me!!.email)
        assertEquals(3, model.now.nextFree!!.size)
    }

    @Test
    fun `ignores a code it didn't ask for`() {
        store.saved = null
        val model = model()
        model.finishSignIn("planted")
        assertNull(model.now.account)
        assertTrue(hosted.calls.isEmpty())
    }

    @Test
    fun `starts over when this phone was signed out elsewhere`() {
        store.saved = SIGNED_IN
        hosted.refusal = ServiceException("Please sign in again.", "unauthenticated")
        val model = model()
        model.refresh()
        assertEquals(AppState(problem = AppModel.SIGNED_OUT), model.now)
        assertNull(store.saved)
    }

    @Test
    fun `changes hours only once they are saved`() {
        store.saved = SIGNED_IN
        val model = model()
        model.refresh()
        model.edit(model.now.me!!.hours.copy(end = "15:00"))
        assertEquals("17:00", hosted.me.hours.end)
        model.saveHours()
        assertEquals("15:00", hosted.me.hours.end)
        assertNull(model.now.draft)
    }

    @Test
    fun `keeps an unsaved change when it is refused`() {
        store.saved = SIGNED_IN
        val model = model()
        model.refresh()
        model.edit(hosted.me.hours.copy(days = emptyList()))
        hosted.refusal = ServiceException("Pick at least one day.", "invalid")
        model.saveHours()
        assertEquals("Pick at least one day.", model.now.problem)
        assertEquals(emptyList<String>(), model.now.draft!!.days)
    }

    @Test
    fun `a paused link is left alone until it is turned back on`() {
        store.saved = SIGNED_IN
        hosted.me = hosted.me.copy(paused = true, takingBookings = false)
        service.refusal = ServiceException(JsonClient.NOT_TIM, "unreadable")
        val model = model()
        model.refresh()
        assertTrue(model.now.isResting)
        assertNull(model.now.problem)
        service.refusal = null
        model.pause(false)
        assertTrue(model.now.canAsk)
        assertEquals(3, model.now.nextFree!!.size)
    }

    @Test
    fun `signing out ends this phone's key on the server`() {
        store.saved = SIGNED_IN
        val model = model()
        model.refresh()
        model.disconnect()
        assertEquals("signOut null", hosted.calls.last())
        assertEquals(AppState(), model.now)
    }

    @Test
    fun `disconnecting forgets the key`() {
        val model = model()
        model.refresh()
        model.disconnect()
        assertNull(store.saved)
        assertEquals(AppState(), model.now)
    }
}
