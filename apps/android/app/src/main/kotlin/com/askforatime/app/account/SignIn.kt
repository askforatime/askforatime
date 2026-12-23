package com.askforatime.app.account

import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/**
 * Google sign-in, done by my.askforatime.com in the browser. The app keeps a random verifier and
 * sends only its hash. Another app that caught the code coming back could not use it.
 */
object SignIn {
    private val url64 = Base64.getUrlEncoder().withoutPadding()

    fun newVerifier(): String = url64.encodeToString(ByteArray(32).also(SecureRandom()::nextBytes))

    fun challenge(verifier: String): String =
        url64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()))

    /** Where sign-in starts. [device] is the name the owner sees in their list of phones. */
    fun url(verifier: String, device: String) =
        Account.MY + "/app/signin?device=" + URLEncoder.encode(device, "UTF-8") +
            "&challenge=" + challenge(verifier)
}
