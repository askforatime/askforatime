package com.askforatime.app.account

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Remembers the account between launches. */
interface AccountStore {
    fun load(): Account?

    fun save(account: Account)

    fun clear()

    /** Keeps the secret of a sign-in under way, since the phone may close the app meanwhile. */
    fun startSignIn(verifier: String)

    /** The secret of the sign-in under way, once. */
    fun finishSignIn(): String?
}

/** Keeps the owner's key sealed with an AES key that never leaves this phone's keystore. */
class SealedAccountStore(context: Context) : AccountStore {
    private val saved = context.getSharedPreferences("account", Context.MODE_PRIVATE)

    override fun load(): Account? {
        val origin = saved.getString(ORIGIN, null) ?: return null
        val sealed = saved.getString(KEY, null) ?: return null
        return try {
            Account(origin, open(sealed, origin))
        } catch (_: GeneralSecurityException) {
            // The keystore was reset, so the owner connects again.
            clear()
            null
        }
    }

    override fun save(account: Account) = saved.edit {
        putString(ORIGIN, account.origin)
        putString(KEY, seal(account.key, account.origin))
    }

    override fun clear() = saved.edit { clear() }

    override fun startSignIn(verifier: String) = saved.edit { putString(VERIFIER, verifier) }

    override fun finishSignIn(): String? {
        val verifier = saved.getString(VERIFIER, null)
        saved.edit { remove(VERIFIER) }
        return verifier
    }

    /** The origin is authenticated with the key, so a sealed key opens only for its own link. */
    private fun seal(text: String, origin: String): String {
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.ENCRYPT_MODE, secret())
        cipher.updateAAD(origin.toByteArray())
        return Base64.encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()), Base64.NO_WRAP)
    }

    private fun open(sealed: String, origin: String): String {
        val bytes = Base64.decode(sealed, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, bytes, 0, IV_BYTES))
        cipher.updateAAD(origin.toByteArray())
        return String(cipher.doFinal(bytes, IV_BYTES, bytes.size - IV_BYTES))
    }

    private fun secret(): SecretKey {
        val keystore = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (keystore.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val purposes = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        val spec = KeyGenParameterSpec.Builder(ALIAS, purposes)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
            .apply { init(spec) }
            .generateKey()
    }

    private companion object {
        const val ORIGIN = "origin"
        const val KEY = "key"
        const val VERIFIER = "verifier"
        const val KEYSTORE = "AndroidKeyStore"
        const val ALIAS = "account"
        const val CIPHER = "AES/GCM/NoPadding"
        const val IV_BYTES = 12
    }
}
