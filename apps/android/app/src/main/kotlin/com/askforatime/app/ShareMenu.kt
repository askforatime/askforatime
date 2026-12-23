package com.askforatime.app

import android.content.ClipData
import android.content.ClipDescription
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import androidx.core.content.FileProvider
import androidx.core.graphics.drawable.toBitmap
import com.askforatime.app.ask.Outgoing
import java.io.File

/** Android's share menu, with Tim and what is being sent at the top. */
object ShareMenu {
    fun of(context: Context, outgoing: Outgoing): Intent {
        val send = Intent(Intent.ACTION_SEND)
            .setType(ClipDescription.MIMETYPE_TEXT_PLAIN)
            .putExtra(Intent.EXTRA_TEXT, outgoing.text)
            .putExtra(Intent.EXTRA_TITLE, outgoing.title)
            // Only the menu draws the picture. It is not an attachment, which would be EXTRA_STREAM.
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData(
            outgoing.title,
            arrayOf(ClipDescription.MIMETYPE_TEXT_PLAIN),
            ClipData.Item(outgoing.text, null, tim(context)),
        )
        // Tim himself takes shared text, but not his own.
        return Intent.createChooser(send, null)
            .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(ComponentName(context, MainActivity::class.java)))
    }

    /** The menu is another app, so it reads the picture from a file this app lends it. */
    private fun tim(context: Context): Uri {
        val file = File(context.cacheDir, "share/tim.png")
        file.parentFile?.mkdirs()
        val picture = checkNotNull(context.getDrawable(R.drawable.share_tim)).toBitmap(SIZE, SIZE)
        file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        return FileProvider.getUriForFile(context, context.packageName + ".share", file)
    }

    private const val SIZE = 360
}
