package com.askforatime.app.api

import java.time.Instant
import java.time.ZoneId

/**
 * The operations the app runs, one function each. The service decides everything about
 * bookings; the app only shows what it answers.
 */
interface BookingService {
    suspend fun describe(): ServiceDescription

    suspend fun availability(eventType: String, week: Int, zone: ZoneId): Availability

    suspend fun bookings(): List<Booking>

    suspend fun invite(eventType: String, starts: List<Instant>, guest: String?): Invite

    suspend fun cancel(token: String): Booking
}

/** A failure whose message can be shown as it is. */
class ServiceException(message: String, val code: String = "") : Exception(message)
