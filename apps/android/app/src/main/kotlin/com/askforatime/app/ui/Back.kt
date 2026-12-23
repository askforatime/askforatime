package com.askforatime.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable

/** Runs [action] for the phone's back gesture while this is on screen. */
@Composable
fun Back(action: () -> Unit) = BackHandler(onBack = action)
