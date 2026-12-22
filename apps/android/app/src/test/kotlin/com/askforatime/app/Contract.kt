package com.askforatime.app

import com.askforatime.app.api.RestBookingService
import java.io.File
import kotlinx.serialization.DeserializationStrategy

/** The real answers in apps/contract, which test/apps-contract.test.js checks against the service. */
object Contract {
    fun text(name: String) = File(System.getProperty("contract")!!, "$name.json").readText()

    fun <T> read(name: String, answer: DeserializationStrategy<T>): T =
        RestBookingService.JSON.decodeFromString(answer, text(name))
}
