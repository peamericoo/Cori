package br.com.cori.patient

import android.Manifest
import android.app.DatePickerDialog
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Image
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import java.time.Instant
import java.time.LocalDate
import org.json.JSONObject

class MainActivity : ComponentActivity() {
    private val model by viewModels<PatientModel>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        enableEdgeToEdge()
        setContent {
            val dark = isSystemInDarkTheme()
            val palette = if (dark) darkColorScheme(
                primary = Color(0xFF90DBCD), onPrimary = Color(0xFF073832),
                primaryContainer = Color(0xFF194540), onPrimaryContainer = Color(0xFFC1F6EB),
                background = Color(0xFF0F1A1C), surface = Color(0xFF152224)
            ) else lightColorScheme(
                primary = Color(0xFF0F766E), onPrimary = Color.White,
                primaryContainer = Color(0xFFDDF2EF), onPrimaryContainer = Color(0xFF113C38),
                background = Color(0xFFF4F7FB), onBackground = Color(0xFF0F172A)
            )
            MaterialTheme(colorScheme = palette) { PatientApp(model) }
        }
    }

    override fun onStart() { super.onStart(); model.resume() }
    override fun onStop() { model.pause(); super.onStop() }
}

private val tabs = listOf(
    "Agenda" to Icons.Outlined.CalendarMonth, "Respostas" to Icons.Outlined.Schedule,
    "Avisos" to Icons.Outlined.Notifications, "Conta" to Icons.Outlined.Person
)

@Composable
private fun Title(text: String) {
    Text(text, style = MaterialTheme.typography.headlineMedium.copy(fontFamily = FontFamily.Serif),
        modifier = Modifier.semantics { heading() })
}

@Composable
private fun Action(text: String, icon: ImageVector, enabled: Boolean = true, click: () -> Unit) {
    OutlinedButton(onClick = click, enabled = enabled,
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
        Icon(icon, contentDescription = null)
        Spacer(Modifier.width(8.dp))
        Text(text)
    }
}

private data class Confirmation(val title: String, val details: String, val accept: () -> Unit)

@Composable
private fun PatientApp(model: PatientModel) {
    val home = model.home
    var confirm by remember(home?.id) { mutableStateOf<Confirmation?>(null) }
    val context = LocalContext.current
    val configured = remember { FirebaseApp.getApps(context).isNotEmpty() }
    val events by PushService.updates.collectAsState()
    LaunchedEffect(events) { if (events > 0) model.sync() }
    LaunchedEffect(configured, home?.id, home?.push, events, model.busy) {
        if (configured && home?.push == true && !model.busy &&
            context.getSharedPreferences("settings", Context.MODE_PRIVATE).getBoolean("push", false) &&
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).areNotificationsEnabled()) {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token -> model.register(token) }
                .addOnFailureListener { model.message = "Falha no registro. Veja seus avisos no app." }
        }
    }
    Scaffold(bottomBar = {
        if (home != null) NavigationBar {
            tabs.forEachIndexed { i, (name, icon) ->
                NavigationBarItem(selected = model.tab == i, onClick = {
                    model.tab = i
                    model.sync()
                }, icon = { Icon(icon, null) }, label = { Text(name) })
            }
        }
    }) { padding ->
        Box(Modifier.fillMaxSize().padding(padding).imePadding(), contentAlignment = Alignment.TopCenter) {
            val scroll = rememberScrollState()
            LaunchedEffect(model.tab, home?.id, model.guideIndex) {
                scroll.scrollTo(0)
            }
            Column(Modifier.widthIn(max = 600.dp).fillMaxWidth().verticalScroll(scroll).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)) {
                if (model.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                if (model.offline) Text("Sem conexão · as informações podem estar desatualizadas.")
                model.message?.let { text ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Image(painterResource(if (model.offline) R.drawable.cori7 else R.drawable.cori2),
                            null, Modifier.size(44.dp))
                        Text(text, Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite })
                        IconButton(onClick = { model.message = null }) { Icon(Icons.Outlined.Close, "Dispensar") }
                    }
                }
                if (home == null) {
                    if (!model.signedIn) Login(model)
                    else {
                        Image(painterResource(R.drawable.cori9), null, Modifier.size(104.dp))
                        Title("Buscando sua agenda")
                        Action("Tentar de novo", Icons.Outlined.Refresh, !model.busy) { model.sync() }
                        Action("Sair", Icons.Outlined.Logout, !model.busy) { model.logout() }
                    }
                } else {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.weight(1f)) { Title(tabs[model.tab].first) }
                        IconButton(onClick = { model.sync() }, enabled = !model.busy) {
                            Icon(Icons.Outlined.Refresh, "Atualizar")
                        }
                    }
                    if (model.guideIndex in guide.indices) Guide(model.guideIndex) {
                        model.showGuide(it)
                    }
                    if (model.tab < 2) Text("Horários em ${home.zone.id.replace('_', ' ')}")
                    val enabled = !model.busy && !model.offline
                    when (model.tab) {
                        0 -> Agenda(home, enabled, { confirm = it }) { visit, action ->
                            model.change("sessions/${visit.id}/actions", JSONObject().put("action", action)
                                .put("expected_updated_at", visit.updated))
                        }
                        1 -> {
                            val waiting = home.visits.upcoming(Instant.now()).filter { it.canConfirm }
                            if (waiting.isEmpty()) Text("Nenhuma proposta pendente.")
                            waiting.forEach { visit ->
                                Text(visit.start.label(home.zone))
                                TextButton(onClick = { model.tab = 0 }) { Text("Responder na agenda") }
                            }
                        }
                        2 -> {
                            if (home.notices.isEmpty()) Text("Sem avisos por enquanto.")
                            home.notices.forEach { note ->
                                if (note.read) Text("Lido · ${note.title}")
                                else Action("Marcar como lido · ${note.title}", Icons.Outlined.MarkEmailRead, enabled) {
                                    model.change("notifications/${note.id}/open")
                                }
                                HorizontalDivider()
                            }
                        }
                        3 -> Account(model, home, enabled, configured) { confirm = it }
                    }
                }
            }
        }
    }
    confirm?.let { prompt ->
        AlertDialog(onDismissRequest = { confirm = null },
            icon = { Image(painterResource(R.drawable.cori5), null, Modifier.size(60.dp)) },
            title = { Text(prompt.title) }, text = { Text(prompt.details) },
            confirmButton = { Button(enabled = !model.busy, onClick = {
                confirm = null
                prompt.accept()
            }) { Text("Confirmar") } },
            dismissButton = { TextButton(onClick = { confirm = null }) { Text("Voltar") } })
    }
}

@Composable
private fun Login(model: PatientModel) {
    var activation by remember { mutableStateOf(false) }
    var identity by remember(activation) { mutableStateOf("") }
    var password by remember(activation) { mutableStateOf("") }
    Image(painterResource(if (activation) R.drawable.cori4 else R.drawable.cori0), null, Modifier.size(126.dp))
    Title(if (activation) "Defina sua senha" else "Bem-vindo ao Cori")
    Text(if (activation) "Solicite ao consultório um código de uso único. Use uma senha de pelo menos 12 caracteres."
        else "Entre para acompanhar suas consultas e avisos.")
    OutlinedTextField(identity, { identity = it }, singleLine = true,
        label = { Text(if (activation) "Código de ativação" else "E-mail") },
        keyboardOptions = KeyboardOptions(keyboardType = if (activation) KeyboardType.Password else KeyboardType.Email),
        visualTransformation = if (activation) PasswordVisualTransformation() else VisualTransformation.None,
        modifier = Modifier.fillMaxWidth())
    OutlinedTextField(password, { password = it }, singleLine = true,
        label = { Text(if (activation) "Nova senha" else "Senha") },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
    Button(onClick = { model.authenticate(identity, password, activation); password = ""; if (activation) identity = "" },
        enabled = !model.busy && identity.isNotBlank() && password.length >= (if (activation) 12 else 1),
        modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) {
        Text(if (activation) "Definir senha" else "Entrar")
    }
    TextButton(onClick = { activation = !activation }, enabled = !model.busy) {
        Text(if (activation) "Voltar para entrar" else "Ativar ou recuperar acesso")
    }
}

@Composable
internal fun Guide(index: Int, navigate: (Int) -> Unit) {
    Surface(shape = MaterialTheme.shapes.extraLarge, color = MaterialTheme.colorScheme.primaryContainer) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            val largeType = LocalDensity.current.fontScale > 1.3f
            val portrait: @Composable () -> Unit = {
                Crossfade(index, label = "Cori") { page ->
                    Image(painterResource(listOf(R.drawable.cori1, R.drawable.cori2, R.drawable.cori3,
                        R.drawable.cori4, R.drawable.cori6)[page]), null, Modifier.size(72.dp))
                }
            }
            val heading: @Composable () -> Unit = {
                Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                    Text("Passo ${index + 1} de ${guide.size}")
                    Text(guide[index].first, style = MaterialTheme.typography.titleLarge)
                }
            }
            if (largeType) { portrait(); heading() }
            else Row(verticalAlignment = Alignment.CenterVertically) { portrait(); heading() }
            Text(guide[index].second)
            val back: @Composable () -> Unit = {
                if (index > 0) TextButton(onClick = { navigate(index - 1) }) { Text("Voltar") }
            }
            val next: @Composable () -> Unit = {
                Button(onClick = { navigate(index + 1) }) {
                    Text(if (index == guide.lastIndex) "Concluir" else "Avançar")
                }
            }
            if (largeType) { back(); next() }
            else Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) { back(); next() }
            if (index < guide.lastIndex) TextButton(onClick = { navigate(guide.size) }) { Text("Pular guia") }
        }
    }
}

@Composable
private fun Agenda(
    home: Home, enabled: Boolean, confirm: (Confirmation) -> Unit,
    act: (Visit, String) -> Unit,
) {
    var selected by remember { mutableStateOf<LocalDate?>(null) }
    val context = LocalContext.current
    val day = selected ?: LocalDate.now(home.zone)
    Action("Calendário · " + day.atStartOfDay(home.zone).toInstant().label(home.zone, "dd MMM yyyy"),
        Icons.Outlined.CalendarMonth) {
        DatePickerDialog(context, { _, year, month, date -> selected = LocalDate.of(year, month + 1, date) },
            day.year, day.monthValue - 1, day.dayOfMonth).show()
    }
    if (selected != null) TextButton(onClick = { selected = null }) { Text("Ver todas as consultas") }
    val visible = home.visits.filter { selected == null || it.start.atZone(home.zone).toLocalDate() == selected }
    val upcoming = visible.upcoming(Instant.now())
    if (visible.isEmpty() && selected != null) Text("Não há consultas nesta data.")
    else if (upcoming.isEmpty() && selected == null) Text("Nenhuma consulta agendada.")
    upcoming.forEachIndexed { i, visit ->
        val date = visit.start.label(home.zone)
        Surface(shape = MaterialTheme.shapes.large,
            color = if (i == 0) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface) {
            Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (i == 0) Text("Próxima consulta", style = MaterialTheme.typography.titleMedium)
                Text(date, style = MaterialTheme.typography.headlineSmall)
                Text("${visit.statusText} · ${visit.place} · até ${visit.end.label(home.zone, "HH:mm")}")
                if (visit.canConfirm) Action("Confirmar presença", Icons.Outlined.CheckCircle, enabled) {
                    confirm(Confirmation("Confirmar presença?", date) { act(visit, "confirm") })
                }
                if (visit.canConfirm) TextButton(onClick = {
                    confirm(Confirmation("Recusar horário?", date) { act(visit, "decline") })
                }, enabled = enabled) { Text("Recusar horário")
                }
            }
        }
    }
    val past = visible.filterNot { it in upcoming }.sortedByDescending { it.start }
    if (past.isNotEmpty()) Title("Histórico")
    past.forEach {
        Text("${it.start.label(home.zone)}\n${it.statusText} · ${it.place}")
        HorizontalDivider()
    }
}

@Composable
private fun Account(model: PatientModel, home: Home, enabled: Boolean, configured: Boolean,
                    confirm: (Confirmation) -> Unit) {
    val context = LocalContext.current
    val allowed = context.getSharedPreferences("settings", Context.MODE_PRIVATE).getBoolean("push", false)
    fun setPush(granted: Boolean) {
        if (granted) {
            model.allowDevice(true)
            model.change("preferences", JSONObject().put("push_enabled", true), "PUT")
        } else model.message = "Permissão negada. Seus avisos continuam disponíveis aqui."
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { setPush(it) }
    Text(home.name, style = MaterialTheme.typography.titleLarge)
    Text(home.practice)
    Action("Rever guia da Cori", Icons.Outlined.HelpOutline) { model.showGuide(0) }
    Text("Comunicação", style = MaterialTheme.typography.titleMedium)
    Text("Os avisos no aparelho são discretos e podem atrasar. Consulte a agenda para verificar mudanças.")
    if (configured && (!home.push || !allowed)) {
        Action("Permitir avisos neste aparelho", Icons.Outlined.Notifications, enabled) {
            if (Build.VERSION.SDK_INT >= 33) permission.launch(Manifest.permission.POST_NOTIFICATIONS)
            else setPush((context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).areNotificationsEnabled())
        }
    } else if (!configured) Text("Envio para aparelhos indisponível nesta versão. Use a aba Avisos.")
    if (home.push) Action("Desativar avisos em todos os aparelhos", Icons.Outlined.NotificationsOff, enabled) {
        confirm(Confirmation("Desativar avisos?", "A central do app continuará disponível.") {
            model.allowDevice(false)
            model.change("preferences", JSONObject().put("push_enabled", false), "PUT")
        })
    }
    HorizontalDivider()
    Text("Acessos", style = MaterialTheme.typography.titleMedium)
    model.sessions.forEach { session ->
        val expiry = session.expires.label(home.zone)
        if (session.current) Text("Este aparelho · vence em $expiry")
        else Action("Encerrar acesso que vence em $expiry", Icons.Outlined.Lock, enabled) {
            confirm(Confirmation("Encerrar outro acesso?", "Será necessário entrar de novo naquele aparelho.") {
                model.revoke(session.id)
            })
        }
    }
    Action("Sair deste aparelho", Icons.Outlined.Logout, !model.busy) {
        confirm(Confirmation("Encerrar sessão?", "Sua agenda será removida deste aparelho.") { model.logout() })
    }
    HorizontalDivider()
    Text("Privacidade", style = MaterialTheme.typography.titleMedium)
    Text("O consultório avaliará o pedido. Uma solicitação não elimina registros automaticamente.")
    listOf("access" to "acesso", "correction" to "correção", "deletion" to "exclusão").forEach { (kind, label) ->
        Action("Solicitar $label", Icons.Outlined.PrivacyTip, enabled) {
            confirm(Confirmation("Enviar pedido de $label?", home.practice) {
                model.change("privacy", JSONObject().put("kind", kind), success = "Solicitação registrada.")
            })
        }
    }
}
