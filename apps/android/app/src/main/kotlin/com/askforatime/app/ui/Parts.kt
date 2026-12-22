package com.askforatime.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Tim's yellow button with its navy ledge. One per screen: the thing to do next. */
@Composable
fun MainButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    height: Dp = 52.dp,
    icon: ImageVector? = null,
) {
    val ink = if (enabled) Brand.Navy else Brand.Slate
    Box(
        modifier
            .padding(bottom = 4.dp)
            .drawBehind {
                drawRoundRect(ink, Offset(0f, 4.dp.toPx()), size, CornerRadius(size.height / 2))
            }
            .clip(CircleShape)
            .background(if (enabled) Brand.Yellow else Color.White)
            .border(2.5.dp, ink, CircleShape)
            .clickable(enabled, role = Role.Button, onClick = onClick)
            .heightIn(min = height)
            .padding(horizontal = 22.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            if (icon != null) Icon(icon, null, Modifier.size(18.dp), ink)
            Text(
                label,
                style = Brand.Heading.copy(fontSize = if (height > 60.dp) 22.sp else 18.sp, color = ink),
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
fun QuietButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    color: Color = Brand.Navy,
) {
    Box(
        modifier
            .clip(CircleShape)
            .background(Color.White)
            .border(2.dp, color, CircleShape)
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 52.dp)
            .padding(horizontal = 22.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, style = Brand.Strong, color = color, textAlign = TextAlign.Center)
    }
}

/** Words that act like a button, with a full-size touch target. */
@Composable
fun TextButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    decoration: TextDecoration = TextDecoration.None,
) {
    Box(
        modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 48.dp)
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, style = Brand.Strong.copy(fontSize = 15.sp, textDecoration = decoration))
    }
}

/** Underlined, as links are on the web. */
@Composable
fun LinkButton(label: String, onClick: () -> Unit, modifier: Modifier = Modifier) =
    TextButton(label, onClick, modifier, TextDecoration.Underline)

/** The way back, lined up with the text under it. */
@Composable
fun HomeLink(onClick: () -> Unit) = TextButton("‹ Home", onClick, Modifier.offset(x = (-8).dp))

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier) = Text(
    text.uppercase(),
    modifier.semantics { heading() },
    style = Brand.Small.copy(fontSize = 13.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 0.8.sp),
)

@Composable
fun Card(
    modifier: Modifier = Modifier,
    color: Color = Color.White,
    content: @Composable ColumnScope.() -> Unit,
) = Column(
    modifier
        .fillMaxWidth()
        .clip(CARD)
        .background(color)
        .border(BorderStroke(2.dp, Brand.Navy), CARD)
        .padding(vertical = 4.dp),
    content = content,
)

private val CARD = RoundedCornerShape(20.dp)

/** One line of a list or card: what it is, a detail, and what a tap does. */
@Composable
fun Line(
    title: String,
    detail: String? = null,
    trailing: String? = null,
    onClick: (() -> Unit)? = null,
    inset: Dp = 16.dp,
) = Row(
    Modifier
        .fillMaxWidth()
        .then(if (onClick == null) Modifier else Modifier.clickable(role = Role.Button, onClick = onClick))
        .heightIn(min = 48.dp)
        .padding(horizontal = inset, vertical = 12.dp),
    horizontalArrangement = Arrangement.spacedBy(12.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(title, style = Brand.Strong)
        if (detail != null) Text(detail, style = Brand.Small)
    }
    if (trailing != null) Text(trailing, style = Brand.Small.copy(fontWeight = FontWeight.ExtraBold))
}

/** A white sheet that rises over the sky, with a navy edge along its top. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) = ModalBottomSheet(
    onClose,
    sheetState = rememberBottomSheetState(SheetValue.Hidden, setOf(SheetValue.Hidden, SheetValue.Expanded)),
    shape = SHEET,
    containerColor = Brand.Navy,
    dragHandle = null,
    contentWindowInsets = { WindowInsets() },
) {
    Column(
        Modifier
            .padding(top = 2.5.dp)
            .clip(SHEET)
            .background(Color.White)
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(start = 18.dp, end = 18.dp, top = 16.dp, bottom = 18.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

private val SHEET = RoundedCornerShape(topStart = 26.dp, topEnd = 26.dp)

@Composable
fun SheetTitle(text: String) =
    Text(text, Modifier.semantics { heading() }, style = Brand.Heading.copy(fontSize = 20.sp, lineHeight = 24.sp))

@Composable
fun Rule(inset: Dp = 16.dp) = HorizontalDivider(Modifier.padding(horizontal = inset), 1.dp, Brand.Rule)

/** Something went wrong, in Tim's words. */
@Composable
fun Problem(text: String, modifier: Modifier = Modifier) = Row(
    modifier
        .fillMaxWidth()
        .clip(CARD)
        .background(Brand.Cream)
        .border(BorderStroke(2.dp, Brand.Navy), CARD)
        .padding(horizontal = 14.dp, vertical = 10.dp),
    horizontalArrangement = Arrangement.spacedBy(10.dp),
    verticalAlignment = Alignment.CenterVertically,
) {
    Tim(Mood.Gone, 40.dp)
    Text(text, Modifier.weight(1f), style = Brand.Body.copy(fontSize = 15.sp))
}
