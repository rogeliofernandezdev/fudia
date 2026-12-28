package com.fudia.pay.core.design

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/** Índigo de Fudia, superficies claras y colores de las billeteras. */
val FudiaPrimary = Color(0xFF4F46E5)
val FudiaPrimaryDark = Color(0xFF3730A3)
val FudiaNavy = Color(0xFF231D61)
val FudiaNavyDeep = Color(0xFF191443)
val FudiaNavigationText = Color(0xFFE0DEFB)
val FudiaCloud = Color(0xFFF7F7FD)
val FudiaCloudLine = Color(0xFFE6E5F2)
val FudiaGreen = Color(0xFF03C056) // brand-600: confirmado
val FudiaGreenDark = Color(0xFF007B35) // brand-700: legible
val FudiaError = Color(0xFFBF2817) // danger-600
val FudiaInk = Color(0xFF221E41)
val FudiaYape = Color(0xFF742284)
val FudiaPlin = Color(0xFF00B8C8)

private val FudiaColorScheme = lightColorScheme(
    primary = FudiaPrimary,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFEEEDFF),
    onPrimaryContainer = FudiaPrimaryDark,
    secondary = FudiaGreen,
    onSecondary = Color.White,
    background = FudiaCloud,
    onBackground = FudiaInk,
    surface = Color.White,
    onSurface = FudiaInk,
    surfaceVariant = Color(0xFFF0EEF8),
    onSurfaceVariant = Color(0xFF55516A),
    error = FudiaError,
    onError = Color.White,
    outline = FudiaCloudLine,
)

@Composable
fun FudiaTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = FudiaColorScheme, content = content)
}
