import { localTime, monthCells, move } from "../office/dates";
export interface Slot {
  scheduled_start_at: string;
  scheduled_end_at: string;
}
export interface Visit extends Slot {
  id: string;
  location_mode: string;
  status: string;
  updated_at: string;
  patient_response?: "confirmed" | "declined" | null;
  patient_responded_at?: string | null;
  patient_observation?: string | null;
  absence_justified_at?: string | null;
  absence_justification?: string | null;
}
export interface Home {
  patient_id: string;
  patient_name: string;
  practice_name: string;
  timezone: string;
  service_modality: string;
  sessions: Visit[];
  notifications: {
    id: string;
    title: string;
    opened_at: string | null;
    entity_type?: "session" | "form" | null;
    entity_id?: string | null;
  }[];
  push_enabled: boolean;
}
export function format(
  iso: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" },
) {
  return new Intl.DateTimeFormat("pt-BR", { ...options, timeZone }).format(new Date(iso));
}
export function clock(iso: string, zone: string) {
  return format(iso, zone, { hour: "2-digit", minute: "2-digit" });
}
export type PatientAction = "confirm" | "decline" | "observe" | "justify_absence";

const labels: Record<string, string> = {
  scheduled: "A confirmar",
  rescheduled: "Novo horário",
  confirmed: "Confirmada",
  canceled: "Cancelada",
  no_show: "Falta registrada",
  completed: "Realizada",
};
export function visitLabel(v: Visit) {
  if (v.patient_response === "declined" && ["scheduled", "rescheduled"].includes(v.status))
    return "Horário recusado";
  return labels[v.status] ?? "Consulta";
}
export function patientOptions(v: Visit, now: number): PatientAction[] {
  const proposed = v.status === "scheduled" || v.status === "rescheduled";
  const active = proposed || v.status === "confirmed";
  if (active && Date.parse(v.scheduled_start_at) > now)
    return proposed && !v.patient_response ? ["confirm", "decline"] : ["observe"];
  if (
    (active || v.status === "no_show") &&
    !v.absence_justified_at &&
    !v.absence_justification &&
    Date.parse(v.scheduled_end_at) <= now
  )
    return ["justify_absence"];
  return [];
}
export function partition(visits: Visit[], now: number) {
  const future: Visit[] = [],
    history: Visit[] = [];
  for (const visit of visits) {
    const planned = ["scheduled", "rescheduled", "confirmed"].includes(visit.status);
    (planned && Date.parse(visit.scheduled_start_at) > now ? future : history).push(visit);
  }
  return { future, history: history.reverse() };
}
export function guideIndex(value: string | null, length: number) {
  if (value === "done") return length;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n < length ? n : 0;
}
export function webKey(value: string) {
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  if (raw.length !== 65 || raw.charCodeAt(0) !== 4)
    throw new Error("Chave de notificação inválida");
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function clinicDate(iso: string | Date, zone: string) {
  return localTime(iso, zone).slice(0, 10);
}
export function monthGrid(month: string, delta: number) {
  const first = move(month + "-01", delta, "month");
  const key = first.slice(0, 7);
  const cells = monthCells(first);
  return { key, days: cells.filter((day) => day.startsWith(key)), offset: cells.indexOf(first) };
}
