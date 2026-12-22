package com.askforatime.app.api

import com.askforatime.app.account.Account
import java.time.Instant
import java.time.ZoneId
import kotlinx.serialization.json.add
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/** Runs operations over REST: reads are `GET` with a query string, writes are `POST` with JSON. */
class RestBookingService(account: Account) : BookingService {
    private val client = JsonClient(account.origin + "/api/v1/", account.key)

    override suspend fun describe() = client.get("service.describe", ServiceDescription.serializer())

    override suspend fun availability(eventType: String, week: Int, zone: ZoneId) =
        client.get(
            "availability.list",
            Availability.serializer(),
            mapOf("event_type" to eventType, "week" to "$week", "time_zone" to zone.id),
        )

    override suspend fun bookings() = client.get("bookings.list", BookingList.serializer()).bookings

    override suspend fun invite(eventType: String, starts: List<Instant>, guest: String?) =
        client.post(
            "invites.create",
            buildJsonObject {
                put("event_type", eventType)
                putJsonArray("starts") { starts.forEach { add(it.toString()) } }
                if (guest != null) put("guest_email", guest)
            },
            Invite.serializer(),
        )

    override suspend fun cancel(token: String) =
        client.post("bookings.cancel", buildJsonObject { put("booking", token) }, Booking.serializer())
}
