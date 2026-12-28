package com.fudia.pay.features.payments

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.fudia.pay.core.design.FudiaCloudLine
import com.fudia.pay.core.design.FudiaGreenDark
import com.fudia.pay.core.design.FudiaNavigationText
import com.fudia.pay.core.design.FudiaPrimary
import com.fudia.pay.core.design.FudiaPrimaryDark
import com.fudia.pay.core.design.FudiaPlin
import com.fudia.pay.core.design.FudiaYape
import com.fudia.pay.features.settings.StatusLabel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import java.math.BigDecimal
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.roundToLong

private enum class Wallet(val provider: String, val label: String, val accent: Color, val ink: Color) {
    Yape("yape", "Yape", FudiaYape, FudiaYape),
    Plin("plin", "Plin", FudiaPlin, Color(0xFF00646E)),
}

private val peru = Locale.forLanguageTag("es-PE")
private val lima = TimeZone.getTimeZone("America/Lima")
private const val PAGE_SIZE = 30

internal data class LocalData<T>(val value: T? = null, val failed: Boolean = false)
internal data class LocalRead<T>(val state: LocalData<T>, val retry: () -> Unit)

@Composable
internal fun <T> observeLocalData(flow: Flow<T>): LocalRead<T> {
    var refresh by remember { mutableIntStateOf(0) }
    val source = remember(flow, refresh) {
        flow.map { LocalData(value = it) }.catch { emit(LocalData(failed = true)) }
    }
    val state by source.collectAsStateWithLifecycle(initialValue = LocalData())
    return LocalRead(state) { refresh++ }
}

@Composable
internal fun PaymentOverview(
    dao: PendingEventDao,
    available: Boolean,
    onDevice: () -> Unit,
    onHistory: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        PaymentSectionTitle("Inicio")
        if (!available) {
            PairingRequired(onDevice)
            return@Column
        }
        val days = remember { observeLocalDay() }
        val day by days.collectAsStateWithLifecycle(initialValue = businessDay())
        val payments = remember(dao, day) { dao.observeDay(day.start, day.end) }
        val read = key(day) { observeLocalData(payments) }
        val events = read.state.value
        when {
            read.state.failed -> PaymentReadError(read.retry)
            events == null -> PaymentSkeleton()
            else -> {
                val byWallet = events.groupBy(PendingEvent::provider)
                SummaryCard(events)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Wallet.entries.forEach { wallet ->
                        PaymentPanel(modifier = Modifier.weight(1f)) {
                            WalletLabel(wallet)
                            Amount(
                                amount = detectedCents(byWallet[wallet.provider].orEmpty()),
                                style = MaterialTheme.typography.titleMedium,
                            )
                        }
                    }
                }
                PaymentPanel {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Actividad de hoy", style = MaterialTheme.typography.titleMedium)
                        TextButton(onClick = onHistory) { Text("Ver historial") }
                    }
                    if (events.isEmpty()) {
                        Text("Todavía no hay pagos detectados hoy.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else {
                        events.take(4).forEachIndexed { index, event ->
                            if (index != 0) HorizontalDivider(color = FudiaCloudLine)
                            PaymentRow(event)
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun PaymentHistory(dao: PendingEventDao, available: Boolean, onDevice: () -> Unit) {
    var provider by rememberSaveable { mutableStateOf<String?>(null) }
    var limit by rememberSaveable { mutableIntStateOf(PAGE_SIZE) }
    val read = if (available) {
        val payments = remember(dao, provider, limit) { dao.observeHistory(provider, limit + 1) }
        key(provider) { observeLocalData(payments) }
    } else null

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { PaymentSectionTitle("Movimientos") }
        if (read == null) {
            item { PairingRequired(onDevice) }
        } else {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = provider == null,
                        onClick = { provider = null; limit = PAGE_SIZE },
                        label = { Text("Todos") },
                        modifier = Modifier.heightIn(min = 44.dp),
                    )
                    Wallet.entries.forEach { wallet ->
                        FilterChip(
                            selected = provider == wallet.provider,
                            onClick = { provider = wallet.provider; limit = PAGE_SIZE },
                            label = { Text(wallet.label, color = wallet.ink) },
                            modifier = Modifier.heightIn(min = 44.dp),
                        )
                    }
                }
            }

            val events = read.state.value
            when {
                read.state.failed -> item { PaymentReadError(read.retry) }
                events == null -> item { PaymentSkeleton() }
                events.isEmpty() -> item {
                    PaymentPanel {
                        Text("No hay movimientos", style = MaterialTheme.typography.titleMedium)
                        val wallet = Wallet.entries.firstOrNull { it.provider == provider }
                        Text(
                            if (wallet == null) "Aquí aparecerán los pagos detectados en este teléfono."
                            else "Este teléfono todavía no ha detectado pagos de ${wallet.label}.",
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                else -> {
                    items(events.take(limit), key = PendingEvent::providerEventKey) { event ->
                        PaymentPanel { PaymentRow(event) }
                    }
                    if (events.size > limit) {
                        item { TextButton(onClick = { limit += PAGE_SIZE }) { Text("Ver más movimientos") } }
                    }
                }
            }
        }
    }
}

@Composable
internal fun PaymentSectionTitle(title: String) {
    Text(
        title,
        modifier = Modifier.semantics { heading() },
        style = MaterialTheme.typography.headlineMedium,
        fontWeight = FontWeight.Bold,
    )
}

@Composable
internal fun PaymentPanel(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(20.dp)
    Surface(modifier = modifier.fillMaxWidth().border(1.dp, FudiaCloudLine, shape), shape = shape, color = Color.White) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
}

@Composable
private fun PairingRequired(onDevice: () -> Unit) {
    PaymentPanel {
        Text("Vincula tu dispositivo", style = MaterialTheme.typography.titleMedium)
        Text("Para ver pagos, vincula este teléfono con el QR del local.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Button(onClick = onDevice) { Text("Ir a Dispositivo") }
    }
}

@Composable
private fun SummaryCard(events: List<PendingEvent>) {
    val shape = RoundedCornerShape(24.dp)
    Box(
        modifier = Modifier.fillMaxWidth().clip(shape)
            .background(Brush.linearGradient(listOf(FudiaPrimaryDark, FudiaPrimary))),
    ) {
        val ring = Color.White.copy(alpha = 0.16f)
        Box(Modifier.align(Alignment.TopEnd).offset(x = 64.dp, y = (-44).dp).size(186.dp).border(1.dp, ring, CircleShape))
        Box(Modifier.align(Alignment.TopEnd).offset(x = 43.dp, y = (-23).dp).size(145.dp).border(1.dp, ring, CircleShape))
        Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Importe detectado hoy", color = FudiaNavigationText, style = MaterialTheme.typography.titleSmall)
            Amount(detectedCents(events), MaterialTheme.typography.displaySmall, Color.White)
            val label = if (events.size == 1) "1 pago detectado" else "${events.size} pagos detectados"
            Text(label, color = FudiaNavigationText, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun WalletLabel(wallet: Wallet) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(9.dp).background(wallet.accent, CircleShape))
        Text(wallet.label, color = wallet.ink, style = MaterialTheme.typography.labelLarge)
    }
}

@Composable
private fun PaymentRow(event: PendingEvent) {
    val wallet = Wallet.entries.firstOrNull { it.provider == event.provider }
    val day = remember(event.occurredAtMillis) {
        SimpleDateFormat("d MMM · HH:mm", peru).apply { timeZone = lima }.format(Date(event.occurredAtMillis))
    }
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            wallet?.let { WalletLabel(it) }
            Text(event.senderName, fontWeight = FontWeight.SemiBold)
            Text(day, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
        }
        Column(verticalArrangement = Arrangement.spacedBy(6.dp), horizontalAlignment = Alignment.End) {
            Amount(cents(event.amount), MaterialTheme.typography.titleMedium)
            if (event.reported) StatusLabel("Enviado a Caja", FudiaGreenDark)
            else StatusLabel("Por enviar", Color(0xFF8C480B))
        }
    }
}

@Composable
private fun Amount(amount: Long, style: TextStyle, color: Color = MaterialTheme.colorScheme.onSurface) {
    val display = remember(amount) {
        NumberFormat.getCurrencyInstance(peru).format(BigDecimal.valueOf(amount, 2))
    }
    Text(display, style = style.copy(fontFeatureSettings = "tnum", fontWeight = FontWeight.Bold), color = color)
}

@Composable
private fun PaymentSkeleton() {
    PaymentPanel {
        val color = MaterialTheme.colorScheme.surfaceVariant
        Box(Modifier.fillMaxWidth(0.44f).height(15.dp).background(color, RoundedCornerShape(6.dp)))
        Box(Modifier.fillMaxWidth(0.68f).height(36.dp).background(color, RoundedCornerShape(8.dp)))
    }
}

@Composable
private fun PaymentReadError(onRetry: () -> Unit) {
    PaymentPanel {
        Text("No pudimos consultar los pagos de este teléfono.")
        TextButton(onClick = onRetry) { Text("Volver a intentar") }
    }
}

private fun cents(amount: Double): Long = (amount * 100).roundToLong()

private fun detectedCents(events: List<PendingEvent>): Long = events.sumOf { cents(it.amount) }

private data class BusinessDay(val start: Long, val end: Long)

private fun businessDay(): BusinessDay {
    val date = Calendar.getInstance(lima).apply {
        set(Calendar.HOUR_OF_DAY, 0)
        set(Calendar.MINUTE, 0)
        set(Calendar.SECOND, 0)
        set(Calendar.MILLISECOND, 0)
    }
    val start = date.timeInMillis
    date.add(Calendar.DAY_OF_YEAR, 1)
    return BusinessDay(start, date.timeInMillis)
}

private fun observeLocalDay(): Flow<BusinessDay> = flow {
    while (true) {
        val day = businessDay()
        emit(day)
        delay((day.end - System.currentTimeMillis()).coerceAtLeast(1))
    }
}
