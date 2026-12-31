import type { SessionLocationMode, SessionStatus } from "../sessions/api/types";
import { getApiBaseUrl } from "../../shared/config/env";

export interface Availability {
  timezone: string;
  weekdays: number[];
  start: string;
  end: string;
  slot_minutes: number;
  break_minutes: number;
  notice_hours: number;
  blocks: { start_at: string; end_at: string }[];
  enabled: boolean;
}
export interface Payment {
  session_id: string;
  patient_name: string;
  scheduled_start_at: string;
  status: string;
  amount_cents: number;
  paid: boolean;
}
export interface Access {
  id: string;
  expires_at: string;
  current: boolean;
}

interface SeriesRequest {
  patient_id: string;
  scheduled_start_at: string;
  scheduled_end_at: string;
  location_mode: SessionLocationMode;
  count: number;
}

interface SeriesVisit extends Omit<SeriesRequest, "patient_id" | "count"> {
  id: string;
  status: SessionStatus;
  updated_at: string;
}

export function officeApi(token: string) {
  async function request(path: string, method = "GET", payload?: unknown, idempotencyKey?: string) {
    const response = await fetch(getApiBaseUrl() + path, {
      method,
      redirect: "error",
      headers: {
        Authorization: "Bearer " + token,
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
        ...(payload ? { "Content-Type": "application/json" } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store",
    });
    if (!response.ok)
      throw Object.assign(new Error("Falha na solicitação."), { statusCode: response.status });
    return response;
  }
  async function json<T>(path: string, method?: string, payload?: unknown): Promise<T> {
    return (await request(path, method, payload)).json();
  }
  return {
    series: async (data: SeriesRequest, key: string): Promise<SeriesVisit[]> =>
      (await request("/v1/admin/series", "POST", data, key)).json(),
    availability: () => json<Availability>("/v1/admin/availability"),
    updateHours: (data: Availability) => json<Availability>("/v1/admin/availability", "PUT", data),
    finance: () => json<Payment[]>("/v1/admin/finance"),
    payment: (id: string, amount_cents: number, paid: boolean) =>
      json<Payment>("/v1/admin/finance/" + encodeURIComponent(id), "PUT", { amount_cents, paid }),
    sessions: () => json<Access[]>("/auth/sessions"),
    revoke: (id: string) =>
      json<{ success: boolean }>("/auth/sessions/" + encodeURIComponent(id), "DELETE"),
  };
}

// Count only ledger entries from the server. A current practice price is not a record
// of what was charged for a past or future visit.
export function paymentTotals(entries: readonly Payment[]) {
  let received = 0;
  let outstanding = 0;
  for (const entry of entries) {
    if (entry.paid) received += entry.amount_cents;
    else if (entry.status !== "canceled") outstanding += entry.amount_cents;
  }
  return { received, outstanding };
}

// Work in cents from input to payload. Comma and dot are decimal separators,
// never thousands separators.
export function amountCents(value: string) {
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return amount <= 100_000_000 ? amount : null;
}
