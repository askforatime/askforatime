package com.askforatime.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun WelcomeScreen(
    busy: Boolean,
    problem: String?,
    onConnect: (link: String, key: String) -> Unit,
    onGetLink: () -> Unit,
) {
    var connecting by rememberSaveable { mutableStateOf(false) }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        if (connecting) {
            // Back returns to the greeting, not out of the app.
            Back { connecting = false }
            ConnectForm(busy, problem, onConnect)
        } else {
            Greeting()
            Spacer(Modifier.height(56.dp))
            MainButton("Connect my link", { connecting = true }, Modifier.fillMaxWidth())
            Spacer(Modifier.height(12.dp))
            QuietButton("I don’t have a link yet", onGetLink, Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun Greeting() {
    Tim(Mood.Asking, 168.dp)
    Spacer(Modifier.height(18.dp))
    Text("ask for a time", style = Brand.Heading.copy(fontSize = 44.sp, lineHeight = 46.sp), textAlign = TextAlign.Center)
    Spacer(Modifier.height(14.dp))
    Text(
        "Need a time? Ask Tim.",
        Modifier.semantics { heading() },
        style = Brand.Heading.copy(fontSize = 26.sp),
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(10.dp))
    Text(
        "I find times that suit you, and you send them in any chat. One tap, and it’s booked.",
        Modifier.widthIn(max = 300.dp),
        style = Brand.Body.copy(fontSize = 17.sp, lineHeight = 25.sp),
        textAlign = TextAlign.Center,
    )
}

@Composable
private fun ConnectForm(busy: Boolean, problem: String?, onConnect: (String, String) -> Unit) {
    var link by rememberSaveable { mutableStateOf("") }
    // Not saveable: the key must not be written into the system's saved state.
    val key = remember { TextFieldState() }
    val connect = { onConnect(link, key.text.toString()) }
    Tim(if (busy) Mood.Checking else Mood.Found, 96.dp)
    Spacer(Modifier.height(8.dp))
    Text("Connect your link", Modifier.semantics { heading() }, style = Brand.Heading)
    Spacer(Modifier.height(16.dp))
    OutlinedTextField(
        link,
        { link = it },
        Modifier.fillMaxWidth(),
        label = { Text("Your link", style = Brand.Small) },
        placeholder = { Text("sam.askforatime.com", style = Brand.Body, color = Brand.Slate) },
        textStyle = Brand.Strong,
        singleLine = true,
        keyboardOptions = KeyboardOptions(
            autoCorrectEnabled = false,
            keyboardType = KeyboardType.Uri,
            imeAction = ImeAction.Next,
        ),
        shape = FIELD,
        colors = fieldColors(),
    )
    Spacer(Modifier.height(12.dp))
    OutlinedSecureTextField(
        key,
        Modifier.fillMaxWidth(),
        label = { Text("Owner key", style = Brand.Small) },
        textStyle = Brand.Strong,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
        onKeyboardAction = { connect() },
        shape = FIELD,
        colors = fieldColors(),
    )
    Spacer(Modifier.height(12.dp))
    Text(
        "Your owner key is on my.askforatime.com, under Show my owner key. If you run your own Tim, it’s the OWNER_TOKEN you set.",
        style = Brand.Small,
    )
    if (problem != null) {
        Spacer(Modifier.height(12.dp))
        Problem(problem)
    }
    Spacer(Modifier.height(20.dp))
    MainButton(if (busy) "Checking…" else "Connect", connect, Modifier.fillMaxWidth(), !busy)
}

private val FIELD = RoundedCornerShape(14.dp)

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedContainerColor = Color.White,
    unfocusedContainerColor = Color.White,
    focusedBorderColor = Brand.Navy,
    unfocusedBorderColor = Brand.Navy,
)
