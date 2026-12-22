package com.askforatime.app

import com.askforatime.app.account.Account
import com.askforatime.app.api.Hours
import com.askforatime.app.api.JsonClient
import com.askforatime.app.api.RestBookingService
import com.askforatime.app.api.RestHostedService
import com.askforatime.app.api.ServiceException
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** The client against a local server that answers with the shared contract. */
class RestBookingServiceTest {
    private var status = 200
    private var answer = ""
    private var seen: Seen? = null

    private class Seen(val method: String, val target: String, val key: String?, val type: String?, val body: String)

    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { exchange ->
            seen = Seen(
                exchange.requestMethod,
                exchange.requestURI.toString(),
                exchange.requestHeaders.getFirst("Authorization"),
                exchange.requestHeaders.getFirst("Content-Type"),
                exchange.requestBody.readBytes().decodeToString(),
            )
            if (status == 302) exchange.responseHeaders.add("Location", "/elsewhere")
            val bytes = answer.toByteArray()
            exchange.sendResponseHeaders(status, bytes.size.toLong())
            exchange.responseBody.use { it.write(bytes) }
        }
        start()
    }
    private val hosted = RestHostedService("d1.device", "http://127.0.0.1:${server.address.port}")
    private val service = RestBookingService(Account("http://127.0.0.1:${server.address.port}", "owner-secret"))

    @After
    fun stop() = server.stop(0)

    @Test
    fun `reads what the service describes`() = runBlocking {
        answer = Contract.text("service.describe")
        val described = service.describe()
        assertEquals("GET /api/v1/service.describe", seen!!.method + " " + seen!!.target)
        assertEquals("Bearer owner-secret", seen!!.key)
        assertEquals("30min", described.eventTypes.first().name)
        assertEquals("confirm", described.bookings.fromAgents)
    }

    @Test
    fun `asks for open times in the phone's zone`() = runBlocking {
        answer = Contract.text("availability.list")
        val listed = service.availability("30min", 1, ZoneId.of("Europe/Madrid"))
        assertEquals("/api/v1/availability.list?event_type=30min&week=1&time_zone=Europe%2FMadrid", seen!!.target)
        assertTrue(listed.slots.isNotEmpty())
    }

    @Test
    fun `tells a held booking from a confirmed one`() = runBlocking {
        answer = Contract.text("bookings.list")
        val (held, confirmed) = service.bookings()
        assertTrue(held.isHeld)
        assertEquals("Claude", held.agent)
        assertTrue(held.confirmBy!!.isBefore(held.start))
        assertTrue(confirmed.isUpcoming)
        assertNull(confirmed.confirmBy)
        assertEquals(listOf("also@example.test"), confirmed.additionalEmails)
    }

    @Test
    fun `sends the chosen times as JSON`() = runBlocking {
        answer = Contract.text("invites.create")
        val invite = service.invite("30min", listOf(Instant.parse("2030-01-15T16:00:00Z")), null)
        assertEquals("POST", seen!!.method)
        assertEquals("application/json", seen!!.type)
        assertEquals("""{"event_type":"30min","starts":["2030-01-15T16:00:00Z"]}""", seen!!.body)
        assertTrue("/i/i1." in invite.url)
    }

    @Test
    fun `shows the service's own words when it refuses`() {
        status = 404
        answer = Contract.text("refusal")
        val refused = refusal()
        assertEquals("Unknown operation.", refused.message)
        assertEquals("not_found", refused.code)
    }

    @Test
    fun `says so when the address isn't a Tim, and never follows a redirect with the key`() {
        answer = "<html>hello</html>"
        assertEquals(JsonClient.NOT_TIM, refusal().message)
        status = 302
        assertEquals(JsonClient.NOT_TIM, refusal().message)
        assertEquals("/api/v1/bookings.list", seen!!.target)
    }

    @Test
    fun `says so when nothing answers`() {
        server.stop(0)
        assertEquals(JsonClient.UNREACHABLE, refusal().message)
    }

    @Test
    fun `trades a sign-in code for this phone's key`() = runBlocking {
        answer = Contract.text("app-token")
        val token = hosted.token("code", "verifier")
        assertEquals("/app/token", seen!!.target)
        assertEquals("""{"code":"code","verifier":"verifier"}""", seen!!.body)
        assertTrue(Account(token.link, token.deviceKey).isSignedIn)
        assertEquals("sam.askforatime.com", Account(token.link, token.deviceKey).host)
    }

    @Test
    fun `reads and changes the owner's account`() = runBlocking {
        answer = Contract.text("app-me")
        val me = hosted.me()
        assertEquals("Bearer d1.device", seen!!.key)
        assertTrue(me.takingBookings && me.devices.single().isThisOne)
        assertEquals(Hours("America/Chicago", listOf("mon", "tue", "wed", "thu", "fri"), "09:00", "17:00", listOf(30)), me.hours)
        hosted.update(me.hours.copy(days = listOf("mon"), lengths = listOf(30, 60)))
        assertEquals(
            """{"zone":"America/Chicago","days":["mon"],"start":"09:00","end":"17:00","lengths":[30,60]}""",
            seen!!.body,
        )
        hosted.pause(true)
        assertEquals("/app/pause {\"paused\":true}", seen!!.target + " " + seen!!.body)
    }

    @Test
    fun `knows when this phone was signed out`() {
        status = 401
        answer = Contract.text("app-error")
        val refused = assertThrows(ServiceException::class.java) { runBlocking { hosted.me() } }
        assertEquals("unauthenticated", refused.code)
    }

    private fun refusal(): ServiceException =
        assertThrows(ServiceException::class.java) { runBlocking { service.bookings() } }
}
