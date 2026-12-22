package com.askforatime.app

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.net.toUri
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.askforatime.app.account.SealedAccountStore
import com.askforatime.app.api.RestBookingService
import com.askforatime.app.api.RestHostedService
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
            Intent.ACTION_VIEW -> model.finishSignIn(intent.data?.getQueryParameter("code"))
        }
    }

    override fun signIn() {
        val page = model.startSignIn(Build.MANUFACTURER.replaceFirstChar(Char::uppercase) + " " + Build.MODEL)
        val tab = CustomTabsIntent.Builder().setShowTitle(true).build()
        start(tab.intent.setData(page.toUri()))
    }

    override fun share(text: String) {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        // Tim himself takes shared text, but not his own.
        val chooser = Intent.createChooser(send, null)
            .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(componentName))
        startActivity(chooser)
    }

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
}
