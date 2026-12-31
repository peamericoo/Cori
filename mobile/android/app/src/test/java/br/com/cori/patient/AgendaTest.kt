package br.com.cori.patient

import java.time.Instant
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AgendaTest {
    private val now = Instant.parse("2026-04-01T12:00:00Z")
    private fun visit(id: String, hours: Long, status: String) =
        Visit(id, now.plusSeconds(hours * 3600), now.plusSeconds(hours * 3600 + 3000), status, "online", now.toString())

    @Test fun onlyUpcomingNonCanceledConsultationsAreActionable() {
        val day = listOf(visit("3", 2, "confirmed"), visit("1", 1, "canceled"),
            visit("2", 1, "rescheduled"), visit("0", -1, "scheduled"))
        assertEquals(listOf("2", "3"), day.upcoming(now).map { it.id })
        assertFalse(day[0].canConfirm)
        assertTrue(day[2].canConfirm)
    }

    @Test fun parsesOffsetsAndPrivateEmptyState() {
        val data = JSONObject("""{"patient_id":"a","patient_name":"Teste","practice_name":"Clínica",
          "timezone":"America/Sao_Paulo","sessions":[{"id":"a","scheduled_start_at":"2026-04-01T09:00:00-03:00",
          "scheduled_end_at":"2026-04-01T09:50:00-03:00","location_mode":"online","updated_at":"x","status":"scheduled",
          "patient_response":"declined"}],"notifications":[],"push_enabled":false}""")
        val home = Home.parse(data)
        assertEquals(now, home.visits.single().start)
        assertFalse(home.visits.single().canConfirm)
        assertFalse(home.push)
    }

    @Test fun retryIsBounded() {
        for (n in 0..100) assertTrue(retryMillis(n) in 750L..60000L)
    }
}
