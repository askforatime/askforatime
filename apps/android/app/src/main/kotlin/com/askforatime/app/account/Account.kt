package com.askforatime.app.account

import java.net.URI
import java.net.URISyntaxException

/** The owner's link and the key that proves they own it. */
data class Account(val origin: String, val key: String) {
    val host: String get() = origin.removePrefix("https://")

    /** Whether we run this link, so its plan and rarer settings are on my.askforatime.com. */
    val isHosted: Boolean get() = host.endsWith(".$HOSTED_DOMAIN")

    // The key never reaches a log through a printed account.
    override fun toString() = "Account($origin)"

    companion object {
        const val HOSTED_DOMAIN = "askforatime.com"
        private val NAME = Regex("[a-z0-9]([a-z0-9-]*[a-z0-9])?")

        /**
         * The origin for what an owner typed: a full link, a host, or only their name on
         * askforatime.com. Null when it isn't an address, or isn't https.
         */
        fun originOf(typed: String): String? {
            val text = typed.trim().lowercase()
            if (NAME.matches(text)) return "https://$text.$HOSTED_DOMAIN"
            return try {
                val uri = URI(if ("://" in text) text else "https://$text")
                val host = uri.host
                if (uri.scheme != "https" || host == null || '.' !in host || uri.userInfo != null) null
                else "https://" + host + (if (uri.port == -1) "" else ":" + uri.port)
            } catch (_: URISyntaxException) {
                null
            }
        }
    }
}
