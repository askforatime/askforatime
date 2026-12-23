package com.askforatime.app.ui

import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.sp
import com.askforatime.app.R

/** The brand, as DESIGN.md gives it. */
object Brand {
    val Yellow = Color(0xFFFFC83D)
    val Navy = Color(0xFF1F2340)
    val Sky = Color(0xFFDFF1FF)
    val Coral = Color(0xFFFF6B5E)
    val Cream = Color(0xFFFFF8E1)
    val Slate = Color(0xFF4A5170)
    val Rule = Color(0xFFE3ECF5)
    val Red = Color(0xFFB3261E)

    @OptIn(ExperimentalTextApi::class)
    private fun font(file: Int, weight: FontWeight) =
        Font(file, weight, variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)))

    val Baloo = FontFamily(font(R.font.baloo_2, FontWeight.ExtraBold))
    val Nunito = FontFamily(
        font(R.font.nunito, FontWeight.Normal),
        font(R.font.nunito, FontWeight.Bold),
        font(R.font.nunito, FontWeight.ExtraBold),
    )

    /** Lines stand as tall as the design says, as they do on the web, whatever the font's own height. */
    private val Lines = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None)

    val Body = TextStyle(
        fontFamily = Nunito,
        fontSize = 16.sp,
        lineHeight = 23.sp,
        lineHeightStyle = Lines,
        color = Navy,
    )
    val Strong = Body.copy(fontWeight = FontWeight.ExtraBold)
    val Small = Body.copy(fontSize = 14.sp, lineHeight = 20.sp, color = Slate)
    val Heading = TextStyle(
        fontFamily = Baloo,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 28.sp,
        lineHeight = 32.sp,
        lineHeightStyle = Lines,
        color = Navy,
    )
}

/** One light look, as on the web: Tim's sky doesn't go dark. */
@Composable
fun BrandTheme(content: @Composable () -> Unit) {
    val colors = lightColorScheme(
        primary = Brand.Navy,
        onPrimary = Color.White,
        secondary = Brand.Yellow,
        onSecondary = Brand.Navy,
        background = Brand.Sky,
        onBackground = Brand.Navy,
        surface = Color.White,
        onSurface = Brand.Navy,
        surfaceContainerLow = Color.White,
        surfaceContainerHigh = Color.White,
        onSurfaceVariant = Brand.Slate,
        outline = Brand.Navy,
        error = Brand.Red,
    )
    MaterialTheme(colorScheme = colors) {
        CompositionLocalProvider(
            LocalContentColor provides Brand.Navy,
            LocalTextStyle provides Brand.Body,
            content = content,
        )
    }
}
