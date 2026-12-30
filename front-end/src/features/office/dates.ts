import type { AgendaView } from "../sessions/api/types";

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

export function localTime(iso: string | Date, timeZone: string) {
  let format = dateFormatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("sv-SE", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    dateFormatters.set(timeZone, format);
  }
  return format.format(new Date(iso)).replace(" ", "T");
}

// Compute candidate offsets on both sides of a DST transition. Never guess
// which occurrence of an ambiguous local time the professional intended.
export function toInstant(wall: string, timezone: string) {
  const reference = Date.parse(wall + ":00Z");
  const choices = new Set<number>();
  for (const delta of [-86400000, 0, 86400000]) {
    const sample = new Date(reference + delta);
    const offset = Date.parse(localTime(sample, timezone) + ":00Z") - sample.getTime();
    const candidate = reference - offset;
    if (localTime(new Date(candidate), timezone) === wall) choices.add(candidate);
  }
  if (choices.size !== 1) throw new Error("Escolha um horário sem mudança de fuso.");
  return new Date([...choices][0]).toISOString();
}

export function move(day: string, amount: number, view: AgendaView = "day") {
  const next = new Date(day + "T12:00Z");
  if (view === "month") {
    const n = next.getUTCDate();
    next.setUTCMonth(next.getUTCMonth() + amount + 1, 0);
    next.setUTCDate(Math.min(n, next.getUTCDate()));
  } else {
    next.setUTCDate(next.getUTCDate() + amount * (view === "week" ? 7 : 1));
  }
  return next.toISOString().slice(0, 10);
}

export function monthCells(day: string) {
  const first = day.slice(0, 7) + "-01";
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const count = new Date(move(move(first, 1, "month"), -1)).getUTCDate();
  return Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, i) =>
    move(first, i - offset),
  );
}

export function dateLabel(
  day: string,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", weekday: "long" },
) {
  return new Date(day + "T00:00:00Z").toLocaleDateString("pt-BR", { ...options, timeZone: "UTC" });
}
