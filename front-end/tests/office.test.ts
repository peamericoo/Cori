import { amountCents, officeApi, paymentTotals, type Payment } from "../src/features/office/admin";
import { move, localTime, toInstant, monthCells } from "../src/features/office/dates";
import { notificationsStore } from "../src/features/notifications/store/notificationsStore";

describe("calendar in practice timezone", () => {
  it("handles a UTC day boundary and a different browser timezone", () => {
    const tz = "America/Sao_Paulo";
    expect(localTime("2026-04-01T01:30:00Z", tz)).toBe("2026-03-31T22:30");
    expect(toInstant("2026-03-31T22:30", tz)).toBe("2026-04-01T01:30:00.000Z");
  });
  it("rejects gaps and ambiguous wall times", () => {
    expect(() => toInstant("2026-03-08T02:30", "America/New_York")).toThrow();
    expect(() => toInstant("2026-11-01T01:30", "America/New_York")).toThrow();
  });
  it("keeps leap days and clamps month boundaries", () => {
    expect(move("2028-01-31", 1, "month")).toBe("2028-02-29");
    expect(move("2027-01-01", -1, "week")).toBe("2026-12-25");
    const days = monthCells("2028-02-17");
    expect(days[0]).toBe("2028-01-31");
    expect(days).toContain("2028-02-29");
    expect(days.length % 7).toEqual(0);
  });
});

it("deduplicates notification replay and preserves read state", () => {
  const item = { id: "A", title: "Novo evento", body: "", createdAt: "2026-03-01" };
  notificationsStore.actions.pushNotification(item);
  notificationsStore.actions.markAllAsRead();
  notificationsStore.actions.pushNotification(item);
  expect(notificationsStore.getState().unreadCount).toBe(0);
  expect(notificationsStore.getState().items).toHaveLength(1);
  notificationsStore.actions.clear();
  expect(notificationsStore.getState().items).toHaveLength(0);
});

it("submits the entire recurring series with one stable idempotency key", async () => {
  const request = jest.spyOn(globalThis, "fetch").mockResolvedValue({
    ok: true,
    json: async () => [],
  } as Response);
  try {
    const series = {
      patient_id: "test",
      location_mode: "online",
      scheduled_start_at: "2026-03-21T11:00Z",
      scheduled_end_at: "2026-03-21T11:50Z",
      count: 2,
    } as const;
    await officeApi("test").series(series, "request-id");
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      expect.stringMatching(/\/v1\/admin\/series$/),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(series),
        headers: expect.objectContaining({
          "Idempotency-Key": "request-id",
          Authorization: "Bearer test",
        }),
      }),
    );
  } finally {
    request.mockRestore();
  }
});

describe("financial report in integer cents", () => {
  const invoice = (status: string, amount_cents: number, paid: boolean): Payment => ({
    session_id: "synthetic",
    patient_name: "Paciente de teste",
    scheduled_start_at: "2026-04-01T12:00Z",
    status,
    amount_cents,
    paid,
  });
  it("keeps an empty or unpriced ledger at zero", () => {
    const zero = { received: 0, outstanding: 0 };
    expect(paymentTotals([])).toEqual(zero);
    expect(paymentTotals([invoice("scheduled", 0, false), invoice("completed", 0, false)])).toEqual(
      zero,
    );
  });
  it("sums payments independently of booking state, omitting only unpaid cancellations from outstanding", () => {
    const rows = [
      invoice("completed", 10001, true),
      invoice("canceled", 123, true),
      invoice("scheduled", 20102, false),
      invoice("canceled", 999999, false),
      invoice("no_show", 10003, false),
      invoice("confirmed", 0, false),
    ];
    expect(paymentTotals(rows)).toEqual({ received: 10124, outstanding: 30105 });
    expect(paymentTotals(rows.filter((r) => r.paid))).toEqual({ received: 10124, outstanding: 0 });
    expect(paymentTotals(rows.filter((r) => !r.paid))).toEqual({ received: 0, outstanding: 30105 });
  });
});

it("converts decimal cents exactly, rejecting excess precision and overflow", () => {
  expect(amountCents("0")).toBe(0);
  expect(amountCents("180,5")).toBe(18050);
  expect(amountCents(" 0.01 ")).toBe(1);
  expect(amountCents("1000000,00")).toBe(100000000);
  for (const invalid of ["", "1.555", "1.222,00", "-2", "1e2", "1000000.01"])
    expect(amountCents(invalid)).toBeNull();
});
