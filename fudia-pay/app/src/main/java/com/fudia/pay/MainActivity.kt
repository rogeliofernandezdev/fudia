package com.fudia.pay

import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.fudia.pay.core.design.FudiaGreen
import com.fudia.pay.core.design.FudiaCloud
import com.fudia.pay.core.design.FudiaHeader
import com.fudia.pay.core.design.FudiaTheme
import com.fudia.pay.core.network.FudiaPayApi
import com.fudia.pay.core.security.DeviceCredentials
import com.fudia.pay.features.pairing.PairingViewModel
import com.fudia.pay.features.pairing.PairingScanner
import com.fudia.pay.features.notifications.ListenerHealth
import com.fudia.pay.features.notifications.ListenerStatus
import com.fudia.pay.features.settings.HomeScreen
import com.fudia.pay.features.settings.ServerStatus
import com.fudia.pay.features.payments.PendingEventDao
import com.fudia.pay.features.sync.PaymentSyncer
import com.fudia.pay.features.sync.PushTokens
import com.fudia.pay.features.sync.SyncScheduler
import com.fudia.pay.features.sync.WakeAlarm
import dagger.hilt.android.AndroidEntryPoint
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import retrofit2.HttpException
import javax.inject.Inject

@HiltViewModel
class SessionViewModel @Inject constructor(
    private val api: FudiaPayApi,
    private val credentials: DeviceCredentials,
    private val scheduler: SyncScheduler,
    private val pushTokens: PushTokens,
    private val syncer: PaymentSyncer,
) : ViewModel() {
    private val _serverStatus = MutableStateFlow(ServerStatus.Unchecked)
    val serverStatus = _serverStatus.asStateFlow()
    private var check: Job? = null
    private var unlinking: Job? = null

    fun startSession() {
        scheduler.schedulePeriodic()
        viewModelScope.launch { pushTokens.sync() }
        checkConnection()
    }

    fun checkConnection() {
        if (!credentials.paired || check?.isActive == true || unlinking?.isActive == true) return
        _serverStatus.value = ServerStatus.Checking
        check = viewModelScope.launch {
            _serverStatus.value = try {
                val session = api.session()
                credentials.organizationName = session.restaurant.name
                credentials.locationName = session.location.name
                ServerStatus.Connected
            } catch (error: CancellationException) {
                throw error
            } catch (error: HttpException) {
                if (error.code() == 401) ServerStatus.Revoked else ServerStatus.Unreachable
            } catch (_: Exception) {
                ServerStatus.Unreachable
            }
        }
    }

    fun unlink(onDone: () -> Unit) {
        if (unlinking?.isActive == true) return
        check?.cancel()
        unlinking = viewModelScope.launch {
            // La revocación remota se hace desde Caja; aquí se limpia el equipo
            // y se pide al backend que deje de despertarlo.
            pushTokens.forget()
            syncer.clearPairing()
            _serverStatus.value = ServerStatus.Unchecked
            onDone()
        }
    }
}

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    @Inject lateinit var credentials: DeviceCredentials
    @Inject lateinit var scheduler: SyncScheduler
    @Inject lateinit var dao: PendingEventDao
    @Inject lateinit var listenerStatus: ListenerStatus

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Barras del sistema sobre la franja marino: iconos claros, contenido
        // con insets para no quedar debajo de la barra de estado.
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
        )
        var session by mutableStateOf(credentials.paired)
        if (credentials.paired) WakeAlarm.schedule(this)
        setContent {
            FudiaTheme {
                val sessionViewModel: SessionViewModel = hiltViewModel()
                val health by listenerStatus.health.collectAsStateWithLifecycle(initialValue = ListenerHealth(0, 0))
                val serverStatus by sessionViewModel.serverStatus.collectAsStateWithLifecycle()
                var pairing by rememberSaveable { mutableStateOf(false) }
                LaunchedEffect(session) {
                    if (session) {
                        pairing = false
                        sessionViewModel.startSession()
                    }
                }

                if (pairing && !session) {
                    WelcomeFlow(
                        onBack = { pairing = false },
                        onPaired = {
                            session = true
                            pairing = false
                            WakeAlarm.schedule(this)
                        },
                    )
                } else {
                    HomeScreen(
                        organization = credentials.organizationName,
                        location = credentials.locationName,
                        paired = session,
                        serverStatus = serverStatus,
                        listenerHealth = health,
                        dao = dao,
                        onPair = { pairing = true },
                        onCheck = sessionViewModel::checkConnection,
                        onSend = scheduler::enqueueNow,
                        onUnlink = { sessionViewModel.unlink { WakeAlarm.cancel(this); session = false } },
                    )
                }
            }
        }
    }
}

/** Bienvenida → escáner incrustado con la identidad de Fudia → vinculado.
 * El QR lo muestra Caja en la computadora: la cámara lo lee y el canje es
 * automático. La cámara no se abre sin permiso concedido. */
@Composable
private fun WelcomeFlow(onBack: () -> Unit, onPaired: () -> Unit) {
    val viewModel: PairingViewModel = hiltViewModel()
    val state by viewModel.state.collectAsState()
    val context = LocalContext.current
    var cameraGranted by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        )
    }
    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        cameraGranted = it
    }
    val startCamera = { if (!cameraGranted) cameraLauncher.launch(Manifest.permission.CAMERA) }
    var scanning by remember { mutableStateOf(false) }
    BackHandler {
        if (!state.pairing && !state.done) {
            if (scanning) {
                viewModel.retryScan()
                scanning = false
            } else onBack()
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Cabecera compartida con Inicio (marca, nombre y descripción de la app).
        FudiaHeader()
        Column(
            modifier = Modifier
                .fillMaxSize()
                .then(if (scanning && !state.done) Modifier.background(FudiaCloud) else Modifier)
                .windowInsetsPadding(WindowInsets.navigationBars)
                .padding(16.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // Una sola acción por estado: «Vincular restaurante» solo antes de
            // abrir el escáner; mientras escanea, el escáner y «Volver».
            if (!state.done && !scanning) {
                Button(
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    onClick = { scanning = true; startCamera() },
                ) { Text("Vincular restaurante") }
            }
            if (!state.done && !scanning) {
                Text(
                    "En tu computadora, abre Locales › Editar local › Dispositivos de pago › «Vincular dispositivo» y apunta la cámara al QR que muestra.",
                    style = MaterialTheme.typography.bodySmall,
                    color = Color(0xFF39507A),
                )
                TextButton(onClick = onBack) { Text("Volver") }
            }

            if (state.done) {
                Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFE3F8E9))) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Vinculado", color = FudiaGreen, style = MaterialTheme.typography.titleMedium)
                        Text("Activa la detección de pagos para empezar a recibir avisos.", style = MaterialTheme.typography.bodyMedium)
                        Button(modifier = Modifier.fillMaxWidth(), onClick = {
                            viewModel.finishPairing()
                            onPaired()
                        }) { Text("Continuar") }
                    }
                }
            } else if (scanning && !cameraGranted) {
                Card {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("La cámara necesita permiso para leer el QR.")
                        Button(modifier = Modifier.fillMaxWidth(), onClick = startCamera) { Text("Conceder cámara") }
                        TextButton(onClick = { scanning = false }) { Text("Volver") }
                    }
                }
            } else if (scanning) {
                PairingScanner(
                    state = state,
                    onScan = viewModel::pair,
                    onRetry = viewModel::retryScan,
                    onBack = { viewModel.retryScan(); scanning = false },
                )
            }
        }
    }
}
