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

export function move(day: string, amount: number, view: CalendarView = "day") {
  const next = new Date(day + "T12:00Z");
  if (view === "month" || view === "year") {
    if (view === "year") amount *= 12;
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

export type CalendarView = AgendaView | "year";

export function yearMonths(day: string) {
  const january = day.slice(0, 4) + "-01-01";
  return Array.from({ length: 12 }, (_, i) => move(january, i, "month"));
}

export function weekCells(day: string) {
  const offset = (new Date(day + "T12:00Z").getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => move(day, i - offset));
}

// Month data can serve all its days, including the overview. A week spanning a
// month boundary gets the exact server range so its edge days stay accurate.
export function agendaPeriod(day: string, view: CalendarView) {
  if (view === "year") return null;
  if (view === "week") {
    const week = weekCells(day);
    if (week[0].slice(0, 7) !== week[6].slice(0, 7))
      return { view: "week" as const, referenceDate: week[0] };
  }
  return { view: "month" as const, referenceDate: day.slice(0, 7) + "-01" };
}

type SessionState = {
  status: string;
  loading: boolean;
  role: string | null;
  profile: { userId: string; tenantId: string; psychologistId: string | null } | null;
  tokens: object | null;
};

// A refresh preserves the signed-in user. Starting a login, losing access, or
// switching practices drops the entire container, even with no mounted screens.
// Outstanding requests only hold the old, detached container.
export function calendarMemory<T>(
  store: { getState: () => SessionState; subscribe: (listener: () => void) => () => void },
  create: () => T,
) {
  let owner = "";
  let current = create();
  let generation = 0;
  function sync() {
    const state = store.getState();
    const p = state.profile;
    const next =
      state.status === "authenticated" &&
      !state.loading &&
      state.role === "psychologist" &&
      p?.psychologistId &&
      state.tokens
        ? JSON.stringify([p.tenantId, p.userId, p.psychologistId])
        : "";
    if (owner !== next) {
      current = create();
      generation++;
      owner = next;
    }
  }
  sync();
  store.subscribe(sync);
  return () => ({ generation, data: current });
}
