package com.askforatime.app.api

import com.askforatime.app.account.Account
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.add

/** Runs operations over REST: reads are `GET` with a query string, writes are `POST` with JSON. */
class RestBookingService(private val account: Account) : BookingService {
    override suspend fun describe() =
        get("service.describe", emptyMap(), ServiceDescription.serializer())

    override suspend fun availability(eventType: String, week: Int, zone: ZoneId) =
        get(
            "availability.list",
            mapOf("event_type" to eventType, "week" to "$week", "time_zone" to zone.id),
            Availability.serializer(),
        )

    override suspend fun bookings() =
        get("bookings.list", emptyMap(), BookingList.serializer()).bookings

    override suspend fun invite(eventType: String, starts: List<Instant>, guest: String?) =
        post(
            "invites.create",
            buildJsonObject {
                put("event_type", eventType)
                putJsonArray("starts") { starts.forEach { add(it.toString()) } }
                if (guest != null) put("guest_email", guest)
            },
            Invite.serializer(),
        )

    override suspend fun cancel(token: String) =
        post("bookings.cancel", buildJsonObject { put("booking", token) }, Booking.serializer())

    private suspend fun <T> get(
        operation: String,
        query: Map<String, String>,
        answer: DeserializationStrategy<T>,
    ): T {
        val search = query.entries.joinToString("&") { (name, value) ->
            name + "=" + URLEncoder.encode(value, "UTF-8")
        }
        return run(if (search.isEmpty()) operation else "$operation?$search", null, answer)
    }

    private suspend fun <T> post(
        operation: String,
        input: JsonObject,
        answer: DeserializationStrategy<T>,
    ): T = run(operation, input.toString(), answer)

    private suspend fun <T> run(
        path: String,
        body: String?,
        answer: DeserializationStrategy<T>,
    ): T = withContext(Dispatchers.IO) {
        try {
            val (status, text) = send(path, body)
            if (status !in 200..299) throw refusal(text)
            JSON.decodeFromString(answer, text)
        } catch (_: IOException) {
            throw ServiceException(UNREACHABLE, "unreachable")
        } catch (_: SerializationException) {
            throw ServiceException(NOT_TIM, "unreadable")
        } catch (_: IllegalArgumentException) {
            throw ServiceException(NOT_TIM, "unreadable")
        }
    }

    private fun send(path: String, body: String?): Pair<Int, String> {
        val connection =
            URI(account.origin + "/api/v1/" + path).toURL().openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = TIMEOUT
            connection.readTimeout = TIMEOUT
            // A redirect could carry the owner's key to another host.
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Authorization", "Bearer " + account.key)
            connection.setRequestProperty("Accept", "application/json")
            if (body != null) {
                connection.requestMethod = "POST"
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toByteArray()) }
            }
            val status = connection.responseCode
            val stream = if (status < 400) connection.inputStream else connection.errorStream
            return status to (stream?.bufferedReader()?.use { it.readText() } ?: "")
        } finally {
            connection.disconnect()
        }
    }

    private fun refusal(text: String): ServiceException {
        val error = runCatching { JSON.parseToJsonElement(text).jsonObject["error"]!!.jsonObject }
        return error.map {
            ServiceException(
                it.getValue("message").jsonPrimitive.content,
                it.getValue("code").jsonPrimitive.content,
            )
        }.getOrElse { ServiceException(NOT_TIM, "unreadable") }
    }

    companion object {
        const val UNREACHABLE = "I can’t reach your calendar right now. Check your connection and try again."
        const val NOT_TIM = "I didn’t find a Tim at that address. Check your link."
        private const val TIMEOUT = 20_000
        val JSON = Json { ignoreUnknownKeys = true }
    }
}
