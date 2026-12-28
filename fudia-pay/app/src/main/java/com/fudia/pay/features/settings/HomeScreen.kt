package com.fudia.pay.features.settings

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.fudia.pay.BuildConfig
import com.fudia.pay.R
import com.fudia.pay.core.design.FudiaCloud
import com.fudia.pay.core.design.FudiaCloudLine
import com.fudia.pay.core.design.FudiaError
import com.fudia.pay.core.design.FudiaGreenDark
import com.fudia.pay.core.design.FudiaHeader
import com.fudia.pay.core.design.FudiaPrimaryDark
import com.fudia.pay.features.notifications.ListenerHealth
import com.fudia.pay.features.payments.PendingEventDao
import com.fudia.pay.features.payments.PaymentOverview
import com.fudia.pay.features.payments.PaymentHistory
import com.fudia.pay.features.payments.PaymentPanel
import com.fudia.pay.features.payments.PaymentSectionTitle
import com.fudia.pay.features.payments.observeLocalData

internal enum class DetectionState { Off, Connecting, Active }

internal fun detectionState(granted: Boolean, health: ListenerHealth): DetectionState = when {
    !granted -> DetectionState.Off
    !health.connected -> DetectionState.Connecting
    else -> DetectionState.Active
}

internal fun listenerGranted(context: Context): Boolean =
    NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

internal fun batteryExempt(context: Context): Boolean =
    context.getSystemService(PowerManager::class.java)
        ?.isIgnoringBatteryOptimizations(context.packageName) ?: false

enum class ServerStatus(val label: String) {
    Unchecked("Sin comprobar"),
    Checking("Comprobando"),
    Connected("Última comprobación exitosa"),
    Unreachable("Sin respuesta"),
    Revoked("Vinculación rechazada"),
}

private enum class Section(val label: String, @DrawableRes val icon: Int) {
    Home("Inicio", R.drawable.ic_store),
    Payments("Movimientos", R.drawable.ic_cash),
    Device("Dispositivo", R.drawable.ic_device),
    Alerts("Alertas", R.drawable.ic_bell),
}

@Composable
fun HomeScreen(
    organization: String,
    location: String,
    paired: Boolean,
    serverStatus: ServerStatus,
    listenerHealth: ListenerHealth,
    dao: PendingEventDao,
    onPair: () -> Unit,
    onCheck: () -> Unit,
    onSend: () -> Unit,
    onUnlink: () -> Unit,
) {
    var section by rememberSaveable { mutableStateOf(Section.Home) }
    val canViewPayments = paired && serverStatus != ServerStatus.Revoked
    val context = LocalContext.current
    var granted by remember { mutableStateOf(listenerGranted(context)) }
    var exempt by remember { mutableStateOf(batteryExempt(context)) }
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, context) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                granted = listenerGranted(context)
                exempt = batteryExempt(context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    Scaffold(
        containerColor = FudiaCloud,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            FudiaHeader(description = if (paired) location.ifBlank { organization }.ifBlank { null } else null)
        },
        bottomBar = {
            NavigationBar(containerColor = Color.White, tonalElevation = 0.dp) {
                Section.entries.forEach { destination ->
                    NavigationBarItem(
                        selected = section == destination,
                        onClick = { section = destination },
                        icon = { Icon(painterResource(destination.icon), contentDescription = null, modifier = Modifier.size(24.dp)) },
                        label = { Text(destination.label, maxLines = 1) },
                        colors = NavigationBarItemDefaults.colors(
                            indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                            selectedIconColor = FudiaPrimaryDark,
                            selectedTextColor = FudiaPrimaryDark,
                        ),
                    )
                }
            }
        },
    ) { insets ->
        Box(Modifier.fillMaxSize().padding(insets), contentAlignment = Alignment.TopCenter) {
            Box(Modifier.widthIn(max = 600.dp).fillMaxSize()) {
                when (section) {
                    Section.Home -> PaymentOverview(
                        dao = dao,
                        available = canViewPayments,
                        onDevice = { section = Section.Device },
                        onHistory = { section = Section.Payments },
                    )
                    Section.Payments -> PaymentHistory(
                        dao = dao,
                        available = canViewPayments,
                        onDevice = { section = Section.Device },
                    )
                    Section.Device, Section.Alerts -> {
                        val queue = if (paired) {
                            val countFlow = remember(dao) { dao.countFlow() }
                            observeLocalData(countFlow)
                        } else null
                        val detection = detectionState(granted, listenerHealth)

                        Column(
                            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) {
                            if (section == Section.Device) {
                                DeviceScreen(
                                    paired = paired,
                                    organization = organization,
                                    location = location,
                                    status = serverStatus,
                                    detection = detection,
                                    exempt = exempt,
                                    pending = queue?.state?.value,
                                    onPair = onPair,
                                    onCheck = onCheck,
                                    onSend = onSend,
                                    onUnlink = onUnlink,
                                )
                            } else {
                                AlertsScreen(
                                    paired = paired,
                                    status = serverStatus,
                                    detection = detection,
                                    exempt = exempt,
                                    pending = queue?.state?.value,
                                    onDevice = { section = Section.Device },
                                )
                            }
                            if (queue?.state?.failed == true) {
                                PaymentPanel {
                                    Text("No pudimos consultar los pagos pendientes.")
                                    TextButton(onClick = queue.retry) { Text("Volver a intentar") }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DeviceScreen(
    paired: Boolean,
    organization: String,
    location: String,
    status: ServerStatus,
    detection: DetectionState,
    exempt: Boolean,
    pending: Int?,
    onPair: () -> Unit,
    onCheck: () -> Unit,
    onSend: () -> Unit,
    onUnlink: () -> Unit,
) {
    val context = LocalContext.current
    var confirmUnlink by rememberSaveable { mutableStateOf(false) }
    PaymentSectionTitle("Dispositivo")
    PaymentPanel {
        Text("Vinculación", style = MaterialTheme.typography.titleMedium)
        StatusLabel(
            if (status == ServerStatus.Revoked) "Volver a vincular" else if (paired) "Vinculado" else "Sin vincular",
            when {
                status == ServerStatus.Revoked -> FudiaError
                paired -> FudiaGreenDark
                else -> MaterialTheme.colorScheme.onSurfaceVariant
            },
        )
        if (paired) {
            if (organization.isNotBlank()) Text(organization)
            if (location.isNotBlank()) Text(location, color = MaterialTheme.colorScheme.onSurfaceVariant)
            TextButton(onClick = { confirmUnlink = true }) { Text("Desvincular este teléfono") }
        } else {
            Text("Escanea el QR del local para empezar a detectar pagos.")
            Button(onClick = onPair) { Text("Vincular con QR") }
        }
    }

    if (paired) {
        PaymentPanel {
            Text("Detección de pagos", style = MaterialTheme.typography.titleMedium)
            when (detection) {
                DetectionState.Active -> StatusLabel("Activa", FudiaGreenDark)
                DetectionState.Connecting -> StatusLabel("Conectando", WarningInk)
                DetectionState.Off -> {
                    StatusLabel("Permiso pendiente", WarningInk)
                    TextButton(onClick = {
                        context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                    }) { Text("Activar notificaciones") }
                }
            }
            HorizontalDivider(color = FudiaCloudLine)
            Text("Batería", style = MaterialTheme.typography.titleSmall)
            if (exempt) StatusLabel("Sin restricciones", FudiaGreenDark)
            else {
                StatusLabel("Optimización activa", WarningInk)
                TextButton(onClick = {
                    val intent = Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:${context.packageName}"),
                    )
                    runCatching { context.startActivity(intent) }.onFailure {
                        runCatching { context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
                    }
                }) { Text("Ajustar batería") }
            }
        }
    }

    PaymentPanel {
        Text("Diagnóstico", style = MaterialTheme.typography.titleMedium)
        Text(
            BuildConfig.FOODS_API_URL,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (paired) {
            StatusLabel(
                status.label,
                when (status) {
                    ServerStatus.Connected -> FudiaGreenDark
                    ServerStatus.Unreachable, ServerStatus.Revoked -> FudiaError
                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                },
            )
            TextButton(onClick = onCheck, enabled = status != ServerStatus.Checking) {
                Text("Comprobar conexión")
            }
            HorizontalDivider(color = FudiaCloudLine)
            if (pending == null) Text("Pagos por enviar", style = MaterialTheme.typography.titleSmall)
            else {
                Text("Pagos por enviar · $pending", style = MaterialTheme.typography.titleSmall)
                if (pending > 0 && status != ServerStatus.Revoked) {
                    TextButton(onClick = onSend) { Text("Enviar ahora") }
                }
            }
        }
    }

    if (confirmUnlink) {
        AlertDialog(
            onDismissRequest = { confirmUnlink = false },
            title = { Text("¿Desvincular este teléfono?") },
            text = { Text("Se eliminará el historial local y se descartarán los pagos por enviar. Los pagos ya enviados siguen disponibles en Caja.") },
            dismissButton = {
                TextButton(onClick = { confirmUnlink = false }) { Text("Cancelar") }
            },
            confirmButton = {
                TextButton(onClick = { confirmUnlink = false; onUnlink() }) { Text("Desvincular") }
            },
        )
    }
}

private data class ServiceAlert(val title: String, val detail: String, val severity: String = "Revisar")

@Composable
private fun AlertsScreen(
    paired: Boolean,
    status: ServerStatus,
    detection: DetectionState,
    exempt: Boolean,
    pending: Int?,
    onDevice: () -> Unit,
) {
    PaymentSectionTitle("Alertas")
    val alerts = buildList {
        if (!paired) add(ServiceAlert("Dispositivo sin vincular", "Vincula el teléfono con el QR del local."))
        else {
            when (status) {
                ServerStatus.Unreachable -> add(ServiceAlert("Fudia no responde", "Comprueba la conexión desde Dispositivo.", "Sin conexión"))
                ServerStatus.Revoked -> add(ServiceAlert("Fudia rechazó la vinculación", "Desvincula el teléfono y usa un QR nuevo del local."))
                else -> Unit
            }
            when (detection) {
                DetectionState.Off -> add(ServiceAlert("Permiso de notificaciones pendiente", "Actívalo para detectar pagos de Yape y Plin."))
                DetectionState.Connecting -> add(ServiceAlert("Escucha de notificaciones en espera", "Android todavía está conectando el servicio."))
                DetectionState.Active -> Unit
            }
            if (!exempt) add(ServiceAlert("Optimización de batería activa", "Android puede retrasar la detección en segundo plano."))
            if (pending != null && pending > 0) {
                add(ServiceAlert("Pagos pendientes de envío", "Pagos en la cola del teléfono: $pending.", "Pendiente"))
            }
        }
    }
    if (alerts.isEmpty()) {
        PaymentPanel {
            if (pending == null || status == ServerStatus.Checking || status == ServerStatus.Unchecked) {
                Text("Comprobando servicio", style = MaterialTheme.typography.titleMedium)
            } else {
                StatusLabel("Sin alertas activas", FudiaGreenDark)
            }
        }
    } else {
        alerts.forEach { alert ->
            PaymentPanel {
                StatusLabel(alert.severity, WarningInk)
                Text(alert.title, style = MaterialTheme.typography.titleMedium)
                Text(alert.detail, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        TextButton(onClick = onDevice) { Text("Revisar dispositivo") }
    }
}

private val WarningInk = Color(0xFF8C480B)

@Composable
internal fun StatusLabel(label: String, ink: Color) {
    Row(
        modifier = Modifier.background(ink.copy(alpha = 0.09f), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, color = ink, style = MaterialTheme.typography.labelMedium)
    }
}
