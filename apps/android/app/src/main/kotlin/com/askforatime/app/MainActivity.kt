package com.askforatime.app

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.browser.auth.AuthTabIntent
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.net.toUri
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.askforatime.app.account.SealedAccountStore
import com.askforatime.app.api.RestBookingService
import com.askforatime.app.api.RestHostedService
import com.askforatime.app.ask.Outgoing
import com.askforatime.app.ask.guestIn
import com.askforatime.app.ui.App
import com.askforatime.app.ui.BrandTheme
import com.askforatime.app.ui.Phone
import com.askforatime.app.ui.Times
import java.time.ZoneId

class MainActivity : ComponentActivity(), Phone {
    private val model: AppModel by viewModels {
        viewModelFactory {
            initializer {
                AppModel(SealedAccountStore(applicationContext), ::RestBookingService, { RestHostedService(it) })
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Tim's sky is always light, so the clock and icons stay dark even on a phone in dark mode.
        val light = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        enableEdgeToEdge(light, light)
        // A rotation brings the same intent back, and it was already answered.
        if (savedInstanceState == null) answer(intent)
        val times = Times(ZoneId.systemDefault(), resources.configuration.locales[0])
        setContent { BrandTheme { App(model, this, times) } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        answer(intent)
    }

    private fun answer(intent: Intent) {
        when (intent.action) {
            // Something was shared to Tim: ask for a time with whoever it names.
            Intent.ACTION_SEND -> model.ask(guestIn(intent.getStringExtra(Intent.EXTRA_TEXT)))
            // Sign-in is done in the browser.
            Intent.ACTION_VIEW -> finishSignIn(intent.data)
        }
    }

    override fun signIn() {
        val tab = CustomTabsIntent.Builder().setShowTitle(true).build()
        start(tab.intent.setData(signInPage()))
    }

    private fun signInPage() =
        model.startSignIn(Build.MANUFACTURER.replaceFirstChar(Char::uppercase) + " " + Build.MODEL).toUri()

    /**
     * Chrome shares the phone's Google accounts with its tabs. When one of them needs its password
     * again, Android asks for that before Google can offer another account. A private tab has none.
     */
    override val signInPrivately: (() -> Unit)?
        get() {
            val browser = listOfNotNull(CustomTabsClient.getPackageName(this, null), CHROME)
                .firstOrNull { CustomTabsClient.isEphemeralBrowsingSupported(this, it) } ?: return null
            return {
                val tab = AuthTabIntent.Builder().setEphemeralBrowsingEnabled(true).build()
                tab.intent.setPackage(browser)
                tab.launch(privateSignIn, signInPage(), "askforatime")
            }
        }

    // A private tab answers here. Any other tab answers with an intent.
    private val privateSignIn = AuthTabIntent.registerActivityResultLauncher(this) {
        if (it.resultCode == AuthTabIntent.RESULT_OK) finishSignIn(it.resultUri)
    }

    private fun finishSignIn(answer: Uri?) = model.finishSignIn(answer?.getQueryParameter("code"))

    override fun share(outgoing: Outgoing) = startActivity(ShareMenu.of(this, outgoing))

    override fun open(url: String) {
        // Links come from the service, so only web pages are opened.
        if (url.startsWith("https://")) start(Intent(Intent.ACTION_VIEW, url.toUri()))
    }

    override fun email(address: String) =
        start(Intent(Intent.ACTION_SENDTO, "mailto:".toUri()).putExtra(Intent.EXTRA_EMAIL, arrayOf(address)))

    override fun copy(text: String) {
        getSystemService(ClipboardManager::class.java)
            .setPrimaryClip(ClipData.newPlainText(getString(R.string.app_name), text))
        // From Android 13 the system says so itself.
        if (Build.VERSION.SDK_INT < 33) {
            Toast.makeText(this, "Copied", Toast.LENGTH_SHORT).show()
        }
    }

    private fun start(intent: Intent) {
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "I couldn’t find an app for that.", Toast.LENGTH_SHORT).show()
        }
    }

    private companion object {
        const val CHROME = "com.android.chrome"
    }
}
