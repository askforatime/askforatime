package com.askforatime.app

import com.askforatime.app.api.BookingService
import com.askforatime.app.api.RestBookingService
import com.askforatime.app.api.ServiceException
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
    private val store = FakeStore(OWNER)

    @Before
    fun main() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun reset() = Dispatchers.resetMain()

    private fun model() = AppModel(store, { service }) { ZoneId.of("America/Chicago") }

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
        })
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
        assertTrue(model.shares.first().endsWith("https://ivan.askforatime.com/i/i1.abc"))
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
        }) { ZoneId.of("America/Chicago") }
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
        service.refusal = ServiceException(RestBookingService.UNREACHABLE)
        model.refresh()
        assertEquals(RestBookingService.UNREACHABLE, model.now.problem)
        assertEquals(2, model.now.upcoming.size)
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
