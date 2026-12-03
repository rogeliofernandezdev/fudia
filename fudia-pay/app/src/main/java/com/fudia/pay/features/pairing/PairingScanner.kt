package com.fudia.pay.features.pairing

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.fudia.pay.core.design.FudiaNavyDeep
import com.google.zxing.BarcodeFormat
import com.journeyapps.barcodescanner.BarcodeCallback
import com.journeyapps.barcodescanner.BarcodeResult
import com.journeyapps.barcodescanner.BarcodeView
import com.journeyapps.barcodescanner.CameraPreview
import com.journeyapps.barcodescanner.DefaultDecoderFactory

/** Solo la pantalla de escaneo. La cámara se detiene al salir, al recibir
 * un QR y al pasar a segundo plano; un error requiere reintento explícito. */
@Composable
fun PairingScanner(
    state: PairingViewModel.State,
    onScan: (String) -> Unit,
    onRetry: () -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val currentOnScan by rememberUpdatedState(onScan)
    var cameraFailed by remember { mutableStateOf(false) }
    var cameraReady by remember { mutableStateOf(false) }
    val scanner = remember {
        BarcodeView(context).apply {
            decoderFactory = DefaultDecoderFactory(listOf(BarcodeFormat.QR_CODE))
            // TextureView respeta el recorte redondeado del contenedor Compose.
            setUseTextureView(true)
            addStateListener(object : CameraPreview.StateListener {
                override fun previewSized() = Unit
                override fun previewStarted() { cameraReady = true }
                override fun previewStopped() { cameraReady = false }
                override fun cameraClosed() = Unit
                override fun cameraError(error: Exception) { cameraFailed = true }
            })
        }
    }
    val error = if (cameraFailed) "No pudimos abrir la cámara. Cierra otras apps que la estén usando e inténtalo de nuevo." else state.error
    val canScan = !state.pairing && !state.done && error == null

    DisposableEffect(scanner, lifecycleOwner, canScan) {
        fun resumeScanner() {
            if (canScan) {
                scanner.decodeSingle(object : BarcodeCallback {
                    override fun barcodeResult(result: BarcodeResult) {
                        scanner.pause()
                        currentOnScan(result.text)
                    }
                })
                scanner.resume()
            } else scanner.pause()
        }
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_RESUME -> resumeScanner()
                Lifecycle.Event.ON_PAUSE -> scanner.pause()
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        if (lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) resumeScanner()
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            scanner.stopDecoding()
            scanner.pause()
        }
    }
    BackHandler(enabled = !state.pairing, onBack = onBack)

    PairingScannerContent(
        pairing = state.pairing,
        cameraReady = cameraReady,
        error = error,
        onRetry = { cameraFailed = false; onRetry() },
        onBack = onBack,
        preview = {
            AndroidView(
                factory = { scanner },
                modifier = Modifier.fillMaxSize().onSizeChanged {
                    val side = (minOf(it.width, it.height) * VIEWFINDER_FRACTION).toInt()
                    scanner.framingRectSize = com.journeyapps.barcodescanner.Size(side, side)
                },
            )
        },
    )
}

/** Contenido independiente de la cámara para previsualizar todos los estados. */
@Composable
internal fun PairingScannerContent(
    pairing: Boolean,
    cameraReady: Boolean,
    error: String?,
    onRetry: () -> Unit,
    onBack: () -> Unit,
    preview: @Composable () -> Unit,
) {
    var helpExpanded by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
        Column(
            modifier = Modifier.widthIn(max = 460.dp).fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text(
                "Escanea el QR",
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().semantics { heading() },
            )
            Surface(shape = RoundedCornerShape(14.dp), color = FudiaNavyDeep) {
                Box(
                    Modifier.fillMaxWidth().aspectRatio(1.12f)
                        .semantics { contentDescription = "Visor de la cámara para escanear el QR de vinculación" },
                    contentAlignment = Alignment.Center,
                ) {
                    preview()
                    ScannerFrame()
                    if (pairing || error != null || !cameraReady) {
                        Box(
                            Modifier.fillMaxSize().background(FudiaNavyDeep.copy(alpha = .82f)),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (error == null) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(12.dp),
                                    modifier = Modifier.padding(24.dp).semantics { liveRegion = LiveRegionMode.Polite },
                                ) {
                                    CircularProgressIndicator(color = Color.White, modifier = Modifier.size(32.dp), strokeWidth = 3.dp)
                                    Text(
                                        if (pairing) "Vinculando…" else "Abriendo cámara…",
                                        color = Color.White,
                                        style = MaterialTheme.typography.bodyMedium,
                                    )
                                }
                            }
                        }
                    }
                }
            }
            if (error != null) {
                Text(
                    error,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Assertive },
                )
                Button(onClick = onRetry, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                    Text("Volver a escanear")
                }
            } else if (!pairing) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                    TextButton(
                        onClick = { helpExpanded = !helpExpanded },
                        modifier = Modifier.heightIn(min = 48.dp).semantics {
                            stateDescription = if (helpExpanded) "Ayuda abierta" else "Ayuda cerrada"
                        },
                        colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.onSurfaceVariant),
                    ) { Text("¿Dónde encuentro el QR?") }
                    if (helpExpanded) {
                        Text(
                            "En tu computadora: Locales › Editar local › Dispositivos › «Vincular dispositivo».",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
                        )
                    }
                }
            }
            TextButton(onClick = onBack, enabled = !pairing, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                Text("Volver")
            }
        }
    }
}
private const val VIEWFINDER_FRACTION = .76f

/** Marco y zona de lectura coinciden; sin láser ni instrucciones de códigos de barras. */
@Composable
private fun ScannerFrame() {
    Canvas(Modifier.fillMaxSize()) {
        val side = size.minDimension * VIEWFINDER_FRACTION
        val left = (size.width - side) / 2
        val top = (size.height - side) / 2
        val right = left + side
        val bottom = top + side
        val shade = FudiaNavyDeep.copy(alpha = .6f)
        drawRect(shade, size = Size(size.width, top))
        drawRect(shade, topLeft = Offset(0f, bottom), size = Size(size.width, top))
        drawRect(shade, topLeft = Offset(0f, top), size = Size(left, side))
        drawRect(shade, topLeft = Offset(right, top), size = Size(left, side))
        val corner = 24.dp.toPx()
        val path = Path().apply {
            moveTo(left, top + corner); lineTo(left, top); lineTo(left + corner, top)
            moveTo(right - corner, top); lineTo(right, top); lineTo(right, top + corner)
            moveTo(right, bottom - corner); lineTo(right, bottom); lineTo(right - corner, bottom)
            moveTo(left + corner, bottom); lineTo(left, bottom); lineTo(left, bottom - corner)
        }
        drawPath(path, Color.White, style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round))
    }
}
