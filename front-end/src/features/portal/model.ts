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
}
export interface Home {
  patient_id: string;
  patient_name: string;
  practice_name: string;
  timezone: string;
  service_modality: string;
  notice_hours: number;
  sessions: Visit[];
  slots: Slot[];
  notifications: {
    id: string;
    title: string;
    opened_at: string | null;
    entity_type?: "session" | "activity" | "form" | null;
    entity_id?: string | null;
  }[];
  pending_materials?: { activities: number; forms: number };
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
export function groupSlots(slots: Slot[], timeZone: string) {
  const day = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone });
  const groups = new Map<string, Slot[]>();
  for (const slot of slots) {
    const key = day.format(new Date(slot.scheduled_start_at));
    const group = groups.get(key) ?? [];
    group.push(slot);
    groups.set(key, group);
  }
  return Array.from(groups.values());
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
