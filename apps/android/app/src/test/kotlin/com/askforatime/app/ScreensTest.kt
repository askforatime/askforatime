package com.askforatime.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import com.askforatime.app.ui.App
import com.askforatime.app.ui.BrandTheme
import com.askforatime.app.ui.Phone
import com.askforatime.app.ui.Times
import java.io.File
import java.time.ZoneId
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog

/** The app as an owner uses it. Each step's picture is kept in build/screens. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ScreensTest {
    @get:Rule
    val compose = createComposeRule()

    private val service = FakeService()
    private val store = FakeStore(OWNER)
    private val phone = FakePhone()

    private class FakePhone : Phone {
        val done = mutableListOf<String>()

        override fun share(text: String) { done += "share $text" }

        override fun open(url: String) { done += "open $url" }

        override fun email(address: String) { done += "email $address" }

        override fun copy(text: String) { done += "copy $text" }
    }

    private fun start() {
        val chicago = ZoneId.of("America/Chicago")
        val model = AppModel(store, { service }) { chicago }
        compose.setContent { BrandTheme { App(model, phone, Times(chicago, Locale.US)) } }
        compose.waitForIdle()
    }

    private fun tap(label: String) = compose.onNodeWithText(label, substring = true).performClick()

    /** A capture holds the app's own window, so a sheet's window is drawn over it. */
    private fun picture(name: String) {
        compose.waitForIdle()
        val image = compose.onAllNodes(isRoot()).onFirst().captureToImage().asAndroidBitmap()
            .copy(Bitmap.Config.ARGB_8888, true)
        ShadowDialog.getLatestDialog()?.takeIf { it.isShowing }?.window?.decorView?.draw(Canvas(image))
        val file = File(System.getProperty("screens")!!, "$name.png").apply { parentFile!!.mkdirs() }
        file.outputStream().use { image.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun `an owner connects their link`() {
        store.saved = null
        start()
        picture("1-welcome")
        tap("Connect my link")
        compose.onNodeWithText("Your link").performTextInput("ivan")
        compose.onNodeWithText("Owner key").performTextInput("owner-secret")
        picture("2-connect")
        compose.onAllNodesWithText("Connect").onLast().performScrollTo().performClick()
        compose.onNodeWithText("Hi Ivan").assertExists()
        assertEquals(OWNER, store.saved)
    }

    @Test
    fun `home shows free times, a hold and what's coming up`() {
        start()
        compose.onNodeWithText("Claude held Thu Jan 10, 3:00", substring = true).assertExists()
        compose.onNodeWithText("Lunch with sam@example.com").assertExists()
        assertTrue(compose.onAllNodesWithText("al@example.com", substring = true).fetchSemanticsNodes().isEmpty())
        picture("3-home")
    }

    @Test
    fun `an owner leaves one time out and sends the rest`() {
        start()
        tap("Ask for a time")
        compose.onNodeWithText("Wed Jan 16 ·", substring = true).performClick()
        picture("4-ask")
        tap("Send 2 times")
        compose.waitForIdle()
        assertEquals(2, service.invited.single().second.size)
        assertTrue(phone.done.single().startsWith("share Here are 2 times that work for me."))
    }

    @Test
    fun `an owner asks a guest to move, and cancels only after saying so twice`() {
        start()
        tap("Lunch with sam@example.com")
        picture("5-booking")
        tap("Move it")
        assertTrue(phone.done.single().endsWith("https://ivan.askforatime.com/manage/lunch"))
        compose.onNodeWithText("Cancel the meeting").performScrollTo().performClick()
        compose.onNodeWithText("Cancel it?").assertExists()
        assertEquals("confirmed", service.booked.first { it.token == "lunch" }.status)
        compose.onAllNodes(hasText("Cancel the meeting") and hasClickAction()).onLast().performClick()
        compose.onNodeWithText("This one was cancelled.").assertExists()
        picture("6-cancelled")
    }

    @Test
    fun `settings say how the link is set up, and disconnect it`() {
        start()
        tap("Settings")
        tap("Your link")
        assertEquals("copy https://ivan.askforatime.com", phone.done.single())
        picture("7-settings")
        compose.onNodeWithText("Disconnect this phone").performScrollTo().performClick()
        compose.onNodeWithText("Connect my link").assertExists()
    }
}
