package com.askforatime.app.api

import com.askforatime.app.account.Account
import java.time.Instant
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** The owner's account on my.askforatime.com: the same record the web page there changes. */
interface HostedService {
    /** Trades the one-time code that ends sign-in, and the secret that started it, for a key. */
    suspend fun token(code: String, verifier: String): Token

    suspend fun me(): Me

    suspend fun update(hours: Hours): Me

    suspend fun pause(paused: Boolean): Me

    /** Signs out this phone, or another of the owner's devices. */
    suspend fun signOut(device: String? = null)
}

@Serializable
data class Token(@SerialName("device_key") val deviceKey: String, val link: String)

@Serializable
data class Me(
    val link: String,
    @SerialName("display_name") val displayName: String,
    val email: String,
    @SerialName("settings") val hours: Hours,
    val paused: Boolean,
    @SerialName("taking_bookings") val takingBookings: Boolean,
    val plan: Plan,
    val devices: List<Device>,
)

/** When the owner meets, and for how long. Times are "09:00" in [zone]. */
@Serializable
data class Hours(
    val zone: String,
    val days: List<String>,
    val start: String,
    val end: String,
    val lengths: List<Int>,
)

@Serializable
data class Plan(
    val status: String,
    @Serializable(InstantText::class) val renews: Instant? = null,
    @Serializable(InstantText::class) val ends: Instant? = null,
)

@Serializable
data class Device(
    val id: String,
    val name: String,
    @Serializable(InstantText::class) val created: Instant,
    @SerialName("this_device") val isThisOne: Boolean = false,
)

/** `/app/` on the account host. Signing in needs no key yet. */
class RestHostedService(key: String?, host: String = Account.MY) : HostedService {
    private val client = JsonClient("$host/app/", key)

    override suspend fun token(code: String, verifier: String) =
        client.post(
            "token",
            buildJsonObject {
                put("code", code)
                put("verifier", verifier)
            },
            Token.serializer(),
        )

    override suspend fun me() = client.get("me", Me.serializer())

    override suspend fun update(hours: Hours) =
        client.post(
            "settings",
            buildJsonObject {
                put("zone", hours.zone)
                putJsonArray("days") { hours.days.forEach { add(it) } }
                put("start", hours.start)
                put("end", hours.end)
                putJsonArray("lengths") { hours.lengths.forEach { add(it) } }
            },
            Me.serializer(),
        )

    override suspend fun pause(paused: Boolean) =
        client.post("pause", buildJsonObject { put("paused", paused) }, Me.serializer())

    override suspend fun signOut(device: String?) {
        client.post("signout", buildJsonObject { if (device != null) put("device_id", device) }, SignedOut.serializer())
    }

    @Serializable
    private data class SignedOut(@SerialName("signed_out") val device: String)
}
