package br.com.cori.patient

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.random.Random
import org.json.JSONArray
import org.json.JSONObject

const val PATIENT = "/v1/patient"
private val locale = Locale.forLanguageTag("pt-BR")
fun Instant.label(zone: ZoneId, pattern: String = "EEE, dd MMM yyyy · HH:mm"): String =
    DateTimeFormatter.ofPattern(pattern, locale).withZone(zone).format(this)

fun <T> JSONArray.rows(decode: (JSONObject) -> T) = List(length()) { decode(getJSONObject(it)) }

data class Slot(val start: Instant, val end: Instant) {
    fun body(): JSONObject = JSONObject().put("scheduled_start_at", start.toString())
        .put("scheduled_end_at", end.toString())
}

data class Visit(
    val id: String, val start: Instant, val end: Instant, val status: String, val mode: String,
    val updated: String, val response: String? = null,
) {
    val proposed get() = status == "scheduled" || status == "rescheduled"
    val canConfirm get() = proposed && response == null
    val statusText get() = if (proposed && response == "declined") "Horário recusado" else when (status) {
        "confirmed" -> "Confirmada"
        "scheduled" -> "Agendada"
        "canceled" -> "Cancelada"
        "rescheduled" -> "Reagendada"
        "completed" -> "Realizada"
        "no_show" -> "Falta"
        else -> "Consulte o consultório"
    }
    val place get() = when (mode) {
        "online" -> "Online"
        "presential" -> "Presencial"
        "hybrid" -> "Híbrida"
        else -> "A combinar"
    }
}
fun List<Visit>.upcoming(now: Instant) =
    filter { it.start > now && (it.proposed || it.status == "confirmed") }.sortedBy { it.start }

data class Notice(val id: String, val title: String, val read: Boolean)
data class Access(val id: String, val expires: Instant, val current: Boolean)
data class Home(
    val id: String, val name: String, val practice: String, val zone: ZoneId,
    val visits: List<Visit>, val notices: List<Notice>, val push: Boolean,
) {
    companion object {
        fun parse(json: JSONObject): Home = with(json) {
            Home(
                getString("patient_id"), getString("patient_name"), optString("practice_name", "Consultório"),
                ZoneId.of(getString("timezone")),
                getJSONArray("sessions").rows {
                    Visit(it.getString("id"), Instant.parse(it.getString("scheduled_start_at")),
                        Instant.parse(it.getString("scheduled_end_at")), it.getString("status"),
                        it.getString("location_mode"), it.getString("updated_at"),
                        if (it.isNull("patient_response")) null else it.getString("patient_response"))
                }.distinctBy { it.id },
                getJSONArray("notifications").rows {
                    Notice(it.getString("id"), it.getString("title"), !it.isNull("opened_at"))
                }.distinctBy { it.id },
                getBoolean("push_enabled")
            )
        }
    }
}

fun retryMillis(attempt: Int): Long {
    val ceiling = minOf(60_000L, 1_500L shl attempt.coerceIn(0, 6))
    return Random.nextLong(ceiling / 2, ceiling + 1)
}

val guide = listOf(
    "Sou a Cori" to "Posso mostrar como acompanhar suas consultas. Você pode pular agora e rever este guia em Conta.",
    "Sua próxima consulta" to "A psicóloga marca sua consulta. Confira o dia e o horário em Agenda.",
    "Respostas" to "Confirme ou recuse cada proposta. Se precisar de outro horário, a psicóloga faz a mudança.",
    "Seus avisos" to "Consulte as atualizações aqui. Em Conta, escolha se quer receber avisos neste aparelho.",
    "Tudo pronto" to "Este aplicativo é para a organização de consultas. Não é um canal de urgência ou atendimento contínuo."
)
