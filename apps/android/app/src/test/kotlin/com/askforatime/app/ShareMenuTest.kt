package com.askforatime.app

import android.content.Intent
import android.graphics.BitmapFactory
import androidx.core.content.IntentCompat
import com.askforatime.app.ask.Messages
import com.askforatime.app.ask.Outgoing
import com.askforatime.app.ask.SignedTimes
import com.askforatime.app.ui.Times
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class ShareMenuTest {
    private val times = Times(ZoneId.of("America/Chicago"), Locale.US) { Instant.parse("2026-12-23T17:00:00Z") }
    private val wednesday = Instant.parse("2026-12-23T21:30:00Z")

    private fun title(vararg starts: Instant) = plain(Messages.invite(SignedTimes("https://x", starts.toList()), times).title)

    /** Java puts a narrow space before AM and PM. */
    private fun plain(text: String) = text.replace('\u202F', ' ')

    @Test
    fun `names what is being sent, as the iPhone app does`() {
        assertEquals("Wed Dec 23 at 3:30 PM", title(wednesday))
        assertEquals(
            "3 times: Wed 3:30 PM, Thu 9:00 AM, Mon Jan 4 9:00 AM",
            title(wednesday, Instant.parse("2026-12-24T15:00:00Z"), Instant.parse("2027-01-04T15:00:00Z")),
        )
        val booking = FakeService().booked.first().copy(start = wednesday)
        assertEquals("Move Wed 3:30 PM", plain(Messages.move(booking, times).title))
    }

    @Test
    fun `shows Tim in the menu and sends only the words`() {
        val context = RuntimeEnvironment.getApplication()
        val menu = ShareMenu.of(context, Outgoing("Pick one: https://x", "Wed"))
        val send = IntentCompat.getParcelableExtra(menu, Intent.EXTRA_INTENT, Intent::class.java)!!
        assertEquals("Pick one: https://x", send.getStringExtra(Intent.EXTRA_TEXT))
        assertEquals("Wed", send.getStringExtra(Intent.EXTRA_TITLE))
        assertFalse(send.hasExtra(Intent.EXTRA_STREAM))
        val bytes = context.contentResolver.openInputStream(menu.clipData!!.getItemAt(0).uri)!!.use { it.readBytes() }
        assertEquals(360, BitmapFactory.decodeByteArray(bytes, 0, bytes.size).width)
        File(System.getProperty("screens")!!, "share-tim.png").apply { parentFile!!.mkdirs() }.writeBytes(bytes)
    }
}
