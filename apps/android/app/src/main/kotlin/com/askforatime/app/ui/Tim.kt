package com.askforatime.app.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.repeatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp

/** Tim's moods, with the shapes and loops of `src/surfaces/tim.js`. */
enum class Mood(
    val label: String,
    val leftArm: String,
    val rightArm: String,
    val mouth: String,
    val beat: Int,
) {
    Asking("Tim waving hello", "M30 70 L18 82", "M90 52 L105 32", SMILE, 450),
    Checking("Tim looking side to side", "M30 72 L16 80", "M90 72 L104 80", "M52 72 H68", 1200),
    Found("Tim pointing at the times", "M30 70 L18 82", "M94 66 L112 66", SMILE, 500),
    Booked("Tim jumping with both arms up", "M30 52 L15 32", "M90 52 L105 32", "M47 68 Q60 86 73 68", 420),
    Gone("Tim shrugging", "M30 66 L14 56", "M90 66 L106 56", "M50 75 Q60 69 70 75", 1300),
}

private const val SMILE = "M49 70 Q60 81 71 70"
private const val LEGS = "M50 96 L48 112 M70 96 L72 112"
private const val TICKS = "M60 31 V36 M60 88 V93 M29 62 H34 M86 62 H91"

private fun path(data: String): Path = PathParser().parsePathString(data).toPath()

/**
 * Tim in one mood. Each loop plays six beats and rests. With animations turned off on the
 * phone, Compose jumps straight to the end, which is where Tim stands still.
 */
@Composable
fun Tim(mood: Mood, size: Dp, modifier: Modifier = Modifier) {
    val swing = remember(mood) { Animatable(0f) }
    LaunchedEffect(mood) {
        swing.animateTo(1f, repeatable(BEATS, tween(mood.beat), RepeatMode.Reverse))
        swing.snapTo(0f)
    }
    val legs = remember { path(LEGS) }
    val ticks = remember { path(TICKS) }
    val leftArm = remember(mood) { path(mood.leftArm) }
    val rightArm = remember(mood) { path(mood.rightArm) }
    val mouth = remember(mood) { path(mood.mouth) }
    Canvas(
        modifier.size(size).semantics {
            contentDescription = mood.label
            role = Role.Image
        },
    ) {
        val t = swing.value
        scale(this.size.width / BOX, Offset.Zero) {
            val lift = when (mood) {
                Mood.Found -> -6f * t
                Mood.Booked -> -10f * t
                else -> 0f
            }
            val tilt = if (mood == Mood.Gone) -5f * t else 0f
            rotate(tilt, Offset(60f, 100f)) {
                translate(top = lift) {
                    line(legs, 5f)
                    line(leftArm, 5f)
                    rotate(if (mood == Mood.Asking) 22f * t else 0f, Offset(90f, 52f)) {
                        line(rightArm, 5f)
                        if (mood == Mood.Asking) {
                            drawCircle(Brand.Coral, 5f, Offset(105f, 32f))
                            drawCircle(Brand.Navy, 5f, Offset(105f, 32f), style = Stroke(3f))
                        }
                    }
                    drawCircle(Brand.Yellow, 36f, FACE)
                    drawCircle(Brand.Navy, 36f, FACE, style = Stroke(5f))
                    line(ticks, 3f)
                    val dart = if (mood == Mood.Checking) 5f * t else 0f
                    drawCircle(Brand.Navy, 4.5f, Offset(49f + dart, 57f))
                    drawCircle(Brand.Navy, 4.5f, Offset(71f + dart, 57f))
                    line(mouth, 4f)
                }
            }
        }
    }
}

private const val BOX = 120f
private const val BEATS = 6
private val FACE = Offset(60f, 62f)

private fun DrawScope.line(path: Path, width: Float) =
    drawPath(path, Brand.Navy, style = Stroke(width, cap = StrokeCap.Round))
