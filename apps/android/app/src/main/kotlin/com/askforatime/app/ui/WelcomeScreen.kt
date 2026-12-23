package com.askforatime.app.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.askforatime.app.R

@Composable
fun WelcomeScreen(
    busy: Boolean,
    problem: String?,
    onSignIn: () -> Unit,
    /** Offered once the first way in has been tried. */
    onOtherAccount: (() -> Unit)?,
    onConnect: (link: String, key: String) -> Unit,
) {
    var connecting by rememberSaveable { mutableStateOf(false) }
    if (connecting) {
        // Back returns to the greeting, not out of the app.
        Back { connecting = false }
        return Middle(Modifier.fillMaxSize()) { ConnectForm(busy, problem, onConnect) }
    }
    Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
        Middle(Modifier.weight(1f)) { Greeting() }
        Column(
            Modifier.padding(start = 24.dp, end = 24.dp, top = 12.dp, bottom = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (problem != null) Problem(problem)
            GoogleButton(busy, onSignIn)
            if (onOtherAccount != null && !busy) LinkButton("Use another Google account", onOtherAccount)
            LinkButton("I run my own Tim", { connecting = true })
        }
    }
}

/**
 * Google's own light button, 1.3 times its drawn size. Its colours, font and logo are Google's to
 * set, so they stay out of the brand: https://developers.google.com/identity/branding-guidelines
 */
@Composable
private fun GoogleButton(busy: Boolean, onSignIn: () -> Unit) = Row(
    Modifier
        .fillMaxWidth()
        .clip(CircleShape)
        .background(Color.White)
        .border(1.dp, Color(0xFF747775), CircleShape)
        .clickable(!busy, role = Role.Button, onClick = onSignIn)
        .heightIn(min = 52.dp)
        .padding(horizontal = 16.dp),
    horizontalArrangement = Arrangement.spacedBy(13.dp, Alignment.CenterHorizontally),
    verticalAlignment = Alignment.CenterVertically,
) {
    Image(painterResource(R.drawable.google_g), null, Modifier.size(26.dp))
    Text(
        if (busy) "Signing in…" else "Continue with Google",
        fontFamily = GOOGLE_SANS,
        fontWeight = FontWeight.Medium,
        fontSize = 18.sp,
        lineHeight = 26.sp,
        color = Color(0xFF1F1F1F),
    )
}

private val GOOGLE_SANS = FontFamily(Font(R.font.google_sans_medium, FontWeight.Medium))

/** Centred, and scrolls when the phone is short or its text is large. */
@Composable
private fun Middle(modifier: Modifier, content: @Composable ColumnScope.() -> Unit) = Column(
    modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.Center,
    content = content,
)

@Composable
private fun Greeting() {
    Tim(Mood.Asking, 168.dp)
    Spacer(Modifier.height(10.dp))
    Text("ask for a time", style = Brand.Heading.copy(fontSize = 44.sp, lineHeight = 44.sp), textAlign = TextAlign.Center)
    Text(
        "Need a time? Ask Tim.",
        Modifier.semantics { heading() },
        style = Brand.Heading.copy(fontSize = 26.sp, lineHeight = 30.sp),
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(10.dp))
    Text(
        "I find times that suit you and ask for you, right inside your chats. One tap, and it’s booked.",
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
    Text("Connect your Tim", Modifier.semantics { heading() }, style = Brand.Heading)
    Spacer(Modifier.height(16.dp))
    OutlinedTextField(
        link,
        { link = it },
        Modifier.fillMaxWidth(),
        label = { Text("Your link", style = Brand.Small) },
        placeholder = { Text("book.example.com", style = Brand.Body, color = Brand.Slate) },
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
        "Use the address you deployed to, and the OWNER_TOKEN you set there.",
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
