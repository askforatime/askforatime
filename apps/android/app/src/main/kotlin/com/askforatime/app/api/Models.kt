package com.askforatime.app.api

import java.time.Instant
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder

/** What the service answers, field for field. `apps/contract` holds a real example of each. */
@Serializable
data class ServiceDescription(
    val owner: String,
    @SerialName("time_zone") val timeZone: String,
    @SerialName("event_types") val eventTypes: List<EventType>,
    val bookings: BookingRules,
)

@Serializable
data class EventType(
    val name: String,
    val title: String,
    val minutes: Int,
    @SerialName("booking_page") val bookingPage: String,
)

@Serializable
data class BookingRules(
    /** `confirm`, `direct` or `off`. */
    @SerialName("from_agents") val fromAgents: String,
    @SerialName("confirmation_window_minutes") val confirmationWindowMinutes: Int,
)

@Serializable
data class Availability(
    @SerialName("last_week") val lastWeek: Int,
    val slots: List<Slot>,
)

@Serializable
data class Slot(@Serializable(InstantText::class) val start: Instant)

@Serializable
data class Invite(val url: String)

@Serializable
data class BookingList(val bookings: List<Booking>)

@Serializable
data class Booking(
    /** The manage token, which names the booking in every later call. */
    @SerialName("booking") val token: String,
    val status: String,
    @SerialName("event_type") val eventType: String,
    @Serializable(InstantText::class) val start: Instant,
    @Serializable(InstantText::class) val end: Instant,
    @SerialName("guest_email") val guestEmail: String,
    @SerialName("additional_emails") val additionalEmails: List<String> = emptyList(),
    @SerialName("meeting_url") val meetingUrl: String? = null,
    @SerialName("confirm_by") @Serializable(InstantText::class) val confirmBy: Instant? = null,
    @SerialName("manage_url") val manageUrl: String,
    /** Only `bookings.list` says how a booking came in. */
    val channel: String = "",
    val agent: String = "",
) {
    val isHeld get() = status == "awaiting_confirmation"
    val isUpcoming get() = status in setOf("confirmed", "pending", "rescheduling")
    val canCancel get() = isHeld || isUpcoming
}

/** An ISO 8601 time, as every operation writes one. */
object InstantText : KSerializer<Instant> {
    override val descriptor = PrimitiveSerialDescriptor("InstantText", PrimitiveKind.STRING)
    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())
    override fun deserialize(decoder: Decoder): Instant = Instant.parse(decoder.decodeString())
}
