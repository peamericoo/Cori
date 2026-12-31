package br.com.cori.patient

import java.time.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class OfficeTest {
    private val sp = ZoneId.of("America/Sao_Paulo")
    private val day = LocalDate.parse("2026-04-01")
    private val patient = Contact("example", "Paciente de teste", "visit@example.invalid", "(00) 1234",
        "email", "2026-04-01T00:00:00Z")
    private val slot = Slot(Instant.parse("2026-04-01T12:30:00Z"), Instant.parse("2026-04-01T13:20:00Z"))

    @Test fun convertsPricesWithoutRounding() {
        assertEquals(12590, cents("125,90"))
        assertEquals(12590, cents("125.9"))
        assertNull(cents("13.997"))
        assertNull(cents("-1"))
        assertNull(cents("1000000,01"))
        assertEquals("125,90", 12590.price())
    }

    @Test fun calendarRespectsLocalTimeAndRejectsDstAmbiguity() {
        assertEquals(slot.start, resolveInstant(day, "09:30", sp))
        val ny = ZoneId.of("America/New_York")
        assertNull(resolveInstant(LocalDate.parse("2026-03-08"), "02:30", ny))
        assertNull(resolveInstant(LocalDate.parse("2026-11-01"), "01:30", ny))
        assertTrue(Range.MONTH.path(day, sp).endsWith("timezone=America%2FSao_Paulo"))
        assertEquals(day.plusDays(7), Range.WEEK.move(day, 1))
    }

    @Test fun reschedulePreservesVersionAndIgnoresNotes() {
        val version = "2026-04-01T00:00:00.129438Z"
        val row = slot.body().put("id","demo").put("patient_name","Teste").put("status","confirmed")
            .put("updated_at",version).put("location_mode","online").put("notes","excluded")
        val command = Booking.parse(row).change("reschedule", slot = slot)
        assertEquals("/sessions/demo/actions",command.path)
        assertEquals(version,command.body.getString("expected_updated_at"))
        assertFalse(command.body.has("notes"))
        assertThrows(IllegalArgumentException::class.java) { Booking.parse(row).change("cancel") }
    }

    @Test fun weeklySeriesUsesDedicatedEndpointAndPreservesPatient() {
        val series = book(patient, slot, "online", 3)
        assertEquals("/v1/admin/series", series.path)
        assertEquals(patient.id, series.body.getString("patient_id"))
        assertEquals(3, series.body.getInt("count"))
        assertEquals("/sessions",book(patient, slot, "presential", 1).path)
        assertThrows(IllegalArgumentException::class.java) { book(patient, slot, "online", 13) }
    }

    @Test fun contactUpdatePreservesUneditedFieldsAndFiltersSearch() {
        val original = JSONObject().put("birth_date", "2000-01-01").put("tenant_id", "secret")
        val body = contactPayload(JSONObject().put("full_name", "Teste"), original)
        assertEquals("2000-01-01", body.getString("birth_date"))
        assertFalse(body.has("tenant_id"))
        assertTrue(patient.matches("visit@"))
        assertTrue(patient.matches("001234"))
        assertFalse(patient.matches("999"))
    }

    @Test fun roundTripHoursAndExceptions() {
        val hours = Hours(sp, true, setOf(1,2,5), "08:00","17:00",50,10,24,listOf(slot))
        assertEquals(hours, Hours.parse(hours.save().body.toString()))
        assertFalse(hours.copy(start = "19:00").valid())
        assertFalse(hours.copy(weekdays = emptySet()).valid())
    }

    @Test fun profileExcludesMetadataAndPreservesPreferences() {
        val original = practiceForm(null).put("id","x").put("notification_push_enabled",true)
        val edit = practiceForm(original.toString())
        assertFalse(edit.has("id"))
        assertTrue(edit.getBoolean("notification_push_enabled"))
        assertFalse(practiceForm(null).getBoolean("notification_push_enabled"))
    }

    @Test fun officeRejectsMissingProfessionalIdentity() {
        val row = JSONObject().put("user_id","abc").put("full_name","Teste")
        assertThrows(IllegalArgumentException::class.java) { Professional.parse(row.toString()) }
        assertEquals("abc", Professional.parse(row.put("psychologist_id","test").toString()).id)
    }
}
