import { historyEntry } from "../src/features/office/history";

const base = {
  id: "x",
  createdAt: "2026-01-02T01:30:00Z",
  actorType: "patient",
  actorId: "private",
};
const tz = "America/Sao_Paulo";
it("groups events by practice date and includes both sides of a reschedule", () => {
  const result = historyEntry(
    {
      ...base,
      eventType: "session_rescheduled",
      payload: {
        old_start_at: "2026-01-20T18:00Z",
        new_start_at: "2026-01-21T19:00Z",
        reason: "private",
      },
    },
    tz,
  );
  expect(result).toMatchObject({
    day: "2026-01-01",
    time: "22:30",
    detail: ["Antes · 20/01/2026 às 15:00", "Depois · 21/01/2026 às 16:00"],
  });
  expect(JSON.stringify(result)).not.toContain("private");
});
it("excludes unrecognized events and arbitrary free text", () => {
  expect(historyEntry({ ...base, eventType: "form_submitted", payload: {} }, tz)).toBeNull();
  const row = historyEntry(
    {
      ...base,
      eventType: "session_observation_added",
      payload: { reason: "private", patient_observation: "private", location_mode: "private" },
    },
    tz,
  );
  expect(row).toBeTruthy();
  expect(JSON.stringify(row)).not.toContain("private");
});
it("formats payment amounts without deriving fees", () => {
  const row = historyEntry(
    { ...base, eventType: "payment_updated", payload: { amount_cents: 12050, paid: true } },
    tz,
  );
  expect(row?.detail).toEqual(["R$\u00a0120,50", "Pago"]);
});
