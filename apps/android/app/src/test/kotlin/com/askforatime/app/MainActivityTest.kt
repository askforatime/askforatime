package com.askforatime.app

import androidx.core.view.WindowCompat
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
class MainActivityTest {
    @Test
    @Config(sdk = [34], qualifiers = "night")
    fun `the clock stays readable on a phone in dark mode`() {
        val window = Robolectric.buildActivity(MainActivity::class.java).setup().get().window
        val bars = WindowCompat.getInsetsController(window, window.decorView)
        assertTrue(bars.isAppearanceLightStatusBars)
        assertTrue(bars.isAppearanceLightNavigationBars)
    }
}
