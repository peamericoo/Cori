import type { SessionAction, SessionAgendaItem, SessionDetail } from "../sessions/api/types";
import { localTime, weekCells } from "./dates";

export const captions = {
  scheduled: "Agendada",
  rescheduled: "Reagendada",
  confirmed: "Confirmada",
  completed: "Realizada",
  canceled: "Cancelada",
  no_show: "Falta",
};

export function active(s: SessionAgendaItem) {
  return ["confirmed", "scheduled", "rescheduled"].includes(s.status);
}

export function sessionActions(s: SessionAgendaItem, now: number): SessionAction[] {
  if (!active(s)) return [];
  const actions: SessionAction[] = [];
  if (s.status !== "confirmed" && s.patientResponse !== "declined") actions.push("confirm");
  if (Date.parse(s.scheduledStartAt) > now) actions.push("reschedule");
  if (Date.parse(s.scheduledStartAt) <= now) actions.push("complete", "no_show");
  actions.push("cancel");
  return actions;
}

export const segments = ["Consultas", "Confirmadas", "Pendentes"] as const;
export type Segment = (typeof segments)[number];
export function appointmentsByStatus(entries: SessionAgendaItem[]) {
  return {
    Consultas: entries.filter((s) => s.status !== "canceled" && s.status !== "no_show"),
    Confirmadas: entries.filter((s) => s.status === "confirmed"),
    Pendentes: entries.filter((s) => s.status === "scheduled" || s.status === "rescheduled"),
  };
}

export type AgendaPage = { period: string; rows: SessionAgendaItem[] };

// Reconcile the acknowledged change before revalidating. Never put notes,
// justifications, patient messages or links from a detail response into memory.
export function applyVisit(page: AgendaPage, visit: SessionDetail): AgendaPage {
  const [tz, view, date] = page.period.split("|");
  if (!date) return page;
  const day = localTime(visit.scheduledStartAt, tz).slice(0, 10);
  const within =
    view === "week" ? weekCells(date).includes(day) : day.slice(0, 7) === date.slice(0, 7);
  const rows = page.rows.filter((row) => row.id !== visit.id);
  if (within) {
    rows.push({
      id: visit.id,
      patientId: visit.patientId,
      patientName: visit.patientName,
      psychologistId: visit.psychologistId,
      locationMode: visit.locationMode,
      scheduledStartAt: visit.scheduledStartAt,
      scheduledEndAt: visit.scheduledEndAt,
      confirmationTokenExpiresAt: visit.confirmationTokenExpiresAt,
      status: visit.status,
      updatedAt: visit.updatedAt,
      patientResponse: visit.patientResponse,
      patientRespondedAt: visit.patientRespondedAt,
      hasPatientObservation: visit.hasPatientObservation,
      absenceJustifiedAt: visit.absenceJustifiedAt,
    });
    rows.sort((a, b) => Date.parse(a.scheduledStartAt) - Date.parse(b.scheduledStartAt));
  }
  return { period: page.period, rows };
}
