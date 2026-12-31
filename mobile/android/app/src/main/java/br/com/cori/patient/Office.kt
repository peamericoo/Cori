package br.com.cori.patient

import java.math.BigDecimal
import java.net.URLEncoder
import java.text.Normalizer
import java.text.NumberFormat
import java.time.*
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

private const val ADMIN = "/v1/admin"
const val AVAILABILITY = "$ADMIN/availability"
const val FINANCE = "$ADMIN/finance"
const val VISITS = "/sessions"
const val CONTACTS = "/patients"
const val PROFILE = "/practice-profile"

data class Professional(val id: String, val name: String) {
    companion object {
        fun parse(raw: String): Professional = with(JSONObject(raw)) {
            require(!isNull("psychologist_id") && getString("psychologist_id").isNotBlank())
            Professional(getString("user_id"), getString("full_name"))
        }
    }
}

enum class Range(val key: String, val title: String) {
    DAY("day", "Dia"), WEEK("week", "Semana"), MONTH("month", "Mês");

    fun move(day: LocalDate, delta: Long): LocalDate = when (this) {
        DAY -> day.plusDays(delta)
        WEEK -> day.plusWeeks(delta)
        MONTH -> day.plusMonths(delta)
    }
    fun path(day: LocalDate, zone: ZoneId) =
        "/agenda?view=$key&reference_date=$day&timezone=" + URLEncoder.encode(zone.id, "UTF-8")
}

fun cents(raw: String): Int? {
    val decimal = raw.trim().replace(',', '.')
    if (!decimal.matches(Regex("[0-9]{1,7}([.][0-9]{1,2})?"))) return null
    return BigDecimal(decimal).movePointRight(2).intValueExact().takeIf { it <= 100_000_000 }
}

fun Long.brl(): String =
    NumberFormat.getCurrencyInstance(Locale.forLanguageTag("pt-BR")).format(BigDecimal.valueOf(this, 2))

fun Int.price(): String = BigDecimal.valueOf(toLong(), 2).toPlainString().replace('.', ',')

private fun normalized(value: String): String =
    Normalizer.normalize(value, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase().trim()

data class Contact(val id: String, val name: String, val email: String, val phone: String,
                   val preferred: String, val updated: String) {
    fun matches(term: String): Boolean {
        val q = normalized(term)
        return q.isBlank() || normalized(name).contains(q) || normalized(email).contains(q) ||
            (q.all { it.isDigit() } && phone.filter { it.isDigit() }.contains(q))
    }
    companion object {
        fun parse(item: JSONObject) = with(item) {
            Contact(getString("id"), getString("full_name"),
                if (isNull("email")) "" else getString("email"),
                if (isNull("phone")) "" else getString("phone"),
                getString("preferred_contact_channel"), getString("updated_at"))
        }
    }
}

// PUT replaces the entire contact. Keep fields not edited in the mobile form.
fun contactPayload(edit: JSONObject, original: JSONObject?): JSONObject {
    val form = JSONObject(edit.toString())
    if (original != null) {
        listOf("preferred_name", "birth_date", "pronouns", "emergency_contact_name",
            "emergency_contact_phone", "communication_notes").forEach { field ->
            if (!original.isNull(field)) form.put(field, original.get(field))
        }
    }
    return form
}

fun resolveInstant(day: LocalDate, time: String, zone: ZoneId): Instant? {
    val local = runCatching { LocalDateTime.of(day, LocalTime.parse(time)) }.getOrNull() ?: return null
    // Avoid silently selecting one of two offsets or moving a nonexistent local time.
    val offset = zone.rules.getValidOffsets(local).singleOrNull() ?: return null
    return local.toInstant(offset)
}

data class Command(val path: String, val body: JSONObject, val method: String = "POST")

data class Booking(val patient: String, val item: Visit) {
    val active get() = item.canConfirm || item.status == "confirmed"
    fun change(action: String, reason: String? = null, slot: Slot? = null): Command {
        require(active)
        require(action in listOf("confirm", "cancel", "reschedule", "complete", "no_show"))
        require(action != "cancel" || !reason.isNullOrBlank())
        require((action == "reschedule") == (slot != null))
        val body = (slot?.body() ?: JSONObject()).put("action", action)
            .put("expected_updated_at", item.updated)
        if (!reason.isNullOrBlank()) body.put("reason", reason.trim())
        return Command("$VISITS/${item.id}/actions", body)
    }
    companion object {
        fun parse(row: JSONObject) = with(row) {
            Booking(getString("patient_name"), Visit(getString("id"),
                Instant.parse(getString("scheduled_start_at")), Instant.parse(getString("scheduled_end_at")),
                getString("status"), getString("location_mode"), getString("updated_at")))
        }
    }
}

fun book(patient: Contact, slot: Slot, mode: String, count: Int): Command {
    require(count in 1..12 && slot.start < slot.end)
    require(mode in listOf("online", "hybrid", "presential"))
    val body = slot.body().put("patient_id", patient.id).put("location_mode", mode)
    return if (count > 1) Command("$ADMIN/series", body.put("count", count))
        else Command(VISITS, body)
}

data class Invoice(val id: String, val patient: String, val start: Instant, val status: String,
                   val amount: Int, val paid: Boolean) {
    fun update(value: Int, settled: Boolean) = Command("$FINANCE/$id",
        JSONObject().put("amount_cents", value).put("paid", settled), "PUT")
    companion object {
        fun parse(row: JSONObject) = with(row) {
            Invoice(getString("session_id"), getString("patient_name"),
                Instant.parse(getString("scheduled_start_at")), getString("status"),
                getInt("amount_cents"), getBoolean("paid"))
        }
    }
}

data class Delivery(val title: String, val status: String, val time: Instant) {
    companion object {
        fun parse(row: JSONObject) = with(row) {
            val label = when (getString("status")) {
                "failed" -> "Falhou"
                "queued" -> "Na fila"
                "action_taken" -> "Ação registrada"
                "opened" -> "Lido"
                "sent" -> "Enviado"
                "delivered" -> "Disponível"
                else -> "Em processamento"
            }
            Delivery(getString("title"), label, Instant.parse(getString("created_at")))
        }
    }
}

data class Hours(
    val zone: ZoneId, val enabled: Boolean, val weekdays: Set<Int>, val start: String, val end: String,
    val duration: Int, val gap: Int, val notice: Int, val blocks: List<Slot>,
) {
    fun valid() = weekdays.isNotEmpty() && weekdays.all { it in 1..7 } &&
        duration in 10..240 && gap in 0..120 && notice in 0..720 &&
        start.matches(Regex("([01][0-9]|2[0-3]):[0-5][0-9]")) &&
        end.matches(Regex("([01][0-9]|2[0-3]):[0-5][0-9]")) && start < end &&
        blocks.size <= 200 && blocks.all { it.end > it.start }

    fun save(): Command {
        require(valid())
        val exceptions = JSONArray()
        blocks.forEach { exceptions.put(JSONObject().put("start_at", it.start.toString())
            .put("end_at", it.end.toString())) }
        return Command(AVAILABILITY, JSONObject().put("timezone", zone.id)
            .put("enabled", enabled).put("weekdays", JSONArray(weekdays.sorted()))
            .put("start", start).put("end", end).put("slot_minutes", duration)
            .put("break_minutes", gap).put("notice_hours", notice).put("blocks", exceptions), "PUT")
    }
    companion object {
        fun parse(raw: String) = with(JSONObject(raw)) {
            val days = getJSONArray("weekdays")
            Hours(ZoneId.of(getString("timezone")), getBoolean("enabled"),
                List(days.length()) { days.getInt(it) }.toSet(), getString("start"), getString("end"),
                getInt("slot_minutes"), getInt("break_minutes"), getInt("notice_hours"),
                getJSONArray("blocks").rows {
                    Slot(Instant.parse(it.getString("start_at")), Instant.parse(it.getString("end_at")))
                })
        }
    }
}

fun practiceForm(raw: String?): JSONObject {
    if (raw != null) return JSONObject(raw).apply {
        listOf("id", "tenant_id", "onboarding_completed", "created_at", "updated_at").forEach { remove(it) }
    }
    return JSONObject().put("default_triage_mode", "standard").put("currency", "BRL")
        .put("late_cancellation_window_hours", 24).put("no_show_fee_percent", 0)
        .put("late_cancellation_fee_percent", 0).put("notification_email_enabled", false)
        .put("notification_whatsapp_enabled", false).put("notification_push_enabled", false)
        .put("service_modality", "online").put("session_reminder_hours_before", JSONArray("[24]"))
}

data class Office(
    val professional: Professional, val hours: Hours, val day: LocalDate, val range: Range,
    val visits: List<Booking>, val contacts: List<Contact>, val invoices: List<Invoice>,
    val practice: String?, val notices: List<Delivery>, val noticeContact: String?, val screen: Int,
)
