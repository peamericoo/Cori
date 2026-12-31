package br.com.cori.patient

import android.app.Application
import android.app.NotificationManager
import android.content.Context
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import java.io.IOException
import java.security.MessageDigest
import java.util.UUID
import kotlinx.coroutines.*
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject

class PatientModel(app: Application) : AndroidViewModel(app) {
    private val api = Api()
    private val vault = Vault(app)
    private val settings = app.getSharedPreferences("settings", Context.MODE_PRIVATE)
    private var access: String? = null
    private var guideKey = ""
    private var socket: WebSocket? = null
    private var reconnect: Job? = null
    private var monitor: Job? = null
    private var failures = 0
    private var active = false
    private var pendingReload = false
    private var registered: String? = null

    var home by mutableStateOf<Home?>(null)
        private set
    var sessions by mutableStateOf(emptyList<Access>())
        private set
    var signedIn by mutableStateOf(false)
        private set
    var busy by mutableStateOf(false)
        private set
    var offline by mutableStateOf(false)
        private set
    var message by mutableStateOf<String?>(null)
    var guideIndex by mutableIntStateOf(guide.size)
        private set
    var tab by mutableIntStateOf(0)

    fun resume() {
        active = true
        registered = null
        if (monitor?.isActive == true) return
        monitor = viewModelScope.launch {
            if (!signedIn) {
                launchAction {
                    val saved = try { withContext(Dispatchers.IO) { vault.read() } }
                        catch (_: java.security.GeneralSecurityException) { expire(); return@launchAction }
                    if (saved != null) { signedIn = true; reload() }
                }
            } else sync()
            while (isActive) {
                delay(if (offline) retryMillis(++failures) else 60_000)
                if (signedIn) sync()
            }
        }
    }

    fun pause() {
        active = false
        monitor?.cancel()
        disconnect()
    }

    override fun onCleared() = pause()

    private fun disconnect() {
        reconnect?.cancel()
        socket?.cancel()
        socket = null
    }

    private fun connect() {
        val token = access ?: return
        if (!active || socket != null || reconnect?.isActive == true) return
        socket = api.listen(token, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                viewModelScope.launch {
                    // Treat every event as invalidation, never merge event content into the UI.
                    if (socket == webSocket) {
                        failures = 0
                        sync()
                    }
                }
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) =
                lost(webSocket)
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) =
                lost(webSocket)
            private fun lost(webSocket: WebSocket) {
                viewModelScope.launch {
                    if (socket != webSocket) return@launch
                    webSocket.cancel()
                    socket = null
                    reconnect = launch {
                        delay(retryMillis(failures++))
                        reconnect = null
                        sync()
                    }
                }
            }
        })
    }

    // One request chain at a time prevents concurrent refresh and stale snapshots.
    private fun launchAction(refreshOnConflict: Boolean = false, action: suspend () -> Unit) {
        if (busy) return
        busy = true
        viewModelScope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiError) {
                when (e.status) {
                    401, 403 -> expire()
                    409 -> {
                        message = "Não foi possível aplicar a mudança. Confira o horário, o prazo e seus acessos."
                        pendingReload = pendingReload || refreshOnConflict
                    }
                    422, 400 -> message = "Confira os dados e as regras do consultório."
                    429 -> message = "Muitas tentativas. Aguarde um pouco."
                    else -> message = "Não foi possível concluir. Confira a agenda antes de repetir."
                }
            } catch (_: IOException) {
                offline = true
                message = "Conexão interrompida. Confira se houve alteração ao reconectar."
            } catch (_: Exception) {
                message = "Não foi possível validar a resposta ou abrir o armazenamento seguro."
            } finally {
                busy = false
                if (pendingReload && active && signedIn) {
                    pendingReload = false
                    sync()
                }
            }
        }
    }

    private suspend fun accept(raw: String) {
        val data = JSONObject(raw)
        val refresh = data.getString("refresh_token")
        withContext(Dispatchers.IO) { vault.save(refresh) }
        access = data.getString("access_token")
        signedIn = true
        disconnect()
    }

    fun authenticate(emailOrCode: String, password: String, activate: Boolean) = launchAction {
        message = null
        val form = JSONObject().put(if (activate) "token" else "email", emailOrCode.trim())
            .put("password", password)
        if (activate) {
            api.call("/auth/activate", body = form)
            message = "Senha definida. Entre usando seu e-mail."
        } else {
            accept(api.call("/auth/login", body = form))
            reload()
        }
    }

    private suspend fun authorized(
        path: String, body: JSONObject? = null, method: String = if (body == null) "GET" else "POST",
    ): String {
        val key = if (method == "GET") null else UUID.randomUUID()
        val token = access
        if (token != null) {
            try { return api.call(path, token, body, method, key) }
            catch (e: ApiError) { if (e.status != 401) throw e }
        }
        val refresh = withContext(Dispatchers.IO) { vault.read() } ?: throw ApiError(401)
        accept(api.call("/auth/refresh", body = JSONObject().put("refresh_token", refresh)))
        return api.call(path, access, body, method, key)
    }

    private suspend fun reload() {
        val snapshot = Home.parse(JSONObject(authorized("$PATIENT/home")))
        if (home?.id != snapshot.id) {
            val hash = MessageDigest.getInstance("SHA-256").digest(snapshot.id.toByteArray())
            guideKey = "guide.v1." + hash.joinToString("") { "%02x".format(it) }
            showGuide(settings.getInt(guideKey, 0))
        }
        home = snapshot
        offline = false
        connect()
        if (!snapshot.push) disableLocalPush()
        if (tab == 3) loadSessions()
    }

    fun showGuide(index: Int) {
        guideIndex = index.coerceIn(0, guide.size)
        settings.edit().putInt(guideKey, guideIndex).apply()
        tab = listOf(0, 0, 1, 2, 3).getOrElse(guideIndex) { 0 }
        if (tab == 3 && home != null) sync()
    }

    fun sync() {
        if (busy) pendingReload = true
        else if (signedIn) launchAction { reload() }
    }

    fun change(path: String, data: JSONObject = JSONObject(), method: String = "POST",
               success: String = "Alteração registrada.") = launchAction(refreshOnConflict = true) {
        message = null
        authorized("$PATIENT/$path", data, method)
        message = success
        reload()
    }

    private suspend fun loadSessions() {
        sessions = JSONArray(authorized("/auth/sessions")).rows {
            Access(it.getString("id"), java.time.Instant.parse(it.getString("expires_at")),
                it.getBoolean("current"))
        }
        connect()
    }

    fun revoke(id: String) = launchAction(refreshOnConflict = true) {
        authorized("/auth/sessions/$id", method = "DELETE")
        loadSessions()
        message = "Sessão encerrada."
    }

    fun allowDevice(allow: Boolean) {
        settings.edit().putBoolean("push", allow).apply()
        if (!allow) disableLocalPush()
    }

    fun register(token: String) {
        if (token == registered || home?.push != true || !settings.getBoolean("push", false)) return
        launchAction {
            registered = token
            authorized("$PATIENT/devices", JSONObject().put("platform", "android").put("token", token), "PUT")
            connect()
        }
    }

    private fun disableLocalPush() {
        settings.edit().remove("push").apply()
        registered = null
        (getApplication<Application>().getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancelAll()
    }

    private suspend fun expire() {
        val wasSignedIn = signedIn
        try { clear() }
        catch (e: CancellationException) { throw e }
        catch (_: Exception) {
            message = "Não foi possível limpar a sessão. Revogue-a por outro aparelho."
            return
        }
        message = if (wasSignedIn) "Sessão encerrada. Entre novamente."
            else "Não foi possível entrar. Verifique os dados do acesso de paciente."
    }

    private suspend fun clear() {
        disconnect()
        access = null
        home = null
        sessions = emptyList()
        signedIn = false
        pendingReload = false
        offline = false
        guideIndex = guide.size
        tab = 0
        disableLocalPush()
        withContext(Dispatchers.IO) { vault.clear() }
    }

    fun logout() = launchAction {
        val refresh = try { withContext(Dispatchers.IO) { vault.read() } }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) { null }
        clear()
        message = "Sessão encerrada neste aparelho."
        if (refresh == null) message = "Você saiu daqui. A revogação remota não foi confirmada."
        if (refresh != null) {
            try { api.call("/auth/logout", body = JSONObject().put("refresh_token", refresh)) }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) {
                message = "Você saiu daqui. A revogação remota não foi confirmada."
            }
        }
    }
}
