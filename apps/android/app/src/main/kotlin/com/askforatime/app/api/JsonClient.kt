package com.askforatime.app.api

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/** JSON over HTTPS to one address, with one key. The only code that leaves the phone. */
class JsonClient(private val base: String, private val key: String?) {
    suspend fun <T> get(
        name: String,
        answer: DeserializationStrategy<T>,
        query: Map<String, String> = emptyMap(),
    ): T {
        val search = query.entries.joinToString("&") { (name, value) ->
            name + "=" + URLEncoder.encode(value, "UTF-8")
        }
        return run(if (search.isEmpty()) name else "$name?$search", null, answer)
    }

    suspend fun <T> post(name: String, input: JsonObject, answer: DeserializationStrategy<T>): T =
        run(name, input.toString(), answer)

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
        val connection = URI(base + path).toURL().openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = TIMEOUT
            connection.readTimeout = TIMEOUT
            // A redirect could carry the owner's key to another host.
            connection.instanceFollowRedirects = false
            if (key != null) connection.setRequestProperty("Authorization", "Bearer $key")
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
