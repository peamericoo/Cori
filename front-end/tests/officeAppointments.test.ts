import {
  appointmentsByStatus,
  applyVisit,
  sessionActions,
} from "../src/features/office/appointments";
import type {
  SessionAgendaItem,
  SessionDetail,
  SessionStatus,
} from "../src/features/sessions/api/types";

const item: SessionAgendaItem = {
  id: "one",
  patientId: "P",
  patientName: "Teste",
  psychologistId: "A",
  status: "scheduled",
  locationMode: "online",
  scheduledStartAt: "2026-05-01T00:30Z",
  scheduledEndAt: "2026-05-01T01:20Z",
  confirmationTokenExpiresAt: "2026-06-01T00:30Z",
};
it("leaves declined slots in the schedule and only allows the professional to resolve them", () => {
  const declined = { ...item, patientResponse: "declined" } as const;
  expect(sessionActions(declined, Date.parse("2026-04-30"))).toEqual(["reschedule", "cancel"]);
  expect(sessionActions(declined, Date.parse(item.scheduledStartAt))).toEqual([
    "complete",
    "no_show",
    "cancel",
  ]);
  expect(sessionActions(item, Date.parse("2026-04-30"))).toContain("confirm");
  expect(sessionActions({ ...item, status: "completed" }, Date.now())).toEqual([]);
});
it("preserves category counts including past, declined and terminal appointments", () => {
  const statuses: SessionStatus[] = [
    "confirmed",
    "scheduled",
    "rescheduled",
    "completed",
    "no_show",
    "canceled",
  ];
  const groups = appointmentsByStatus([
    ...statuses.map((status) => ({ ...item, status })),
    { ...item, patientResponse: "declined" },
  ]);
  expect(groups.Consultas).toHaveLength(5);
  expect(groups.Confirmadas).toHaveLength(1);
  expect(groups.Pendentes).toHaveLength(3);
});
it("immediately moves the session across local months without caching any private detail", () => {
  const result: SessionDetail = {
    ...item,
    status: "rescheduled",
    tenantId: "T",
    meetingLink: "private",
    notes: "private",
    patientObservation: "private",
    absenceJustification: "private",
    cancellationReason: null,
    canceledAt: null,
    confirmedAt: null,
    confirmedBy: null,
    rescheduledAt: null,
    createdAt: "",
    updatedAt: "",
  };
  const page = (date: string, view = "month") => ({
    period: "America/Sao_Paulo|" + view + "|" + date,
    rows: [item],
  });
  expect(applyVisit(page("2026-05-01"), result).rows).toEqual([]);
  expect(applyVisit(page("2026-04-27", "week"), result).rows).toHaveLength(1);
  const applied = applyVisit(page("2026-04-01"), result);
  expect(applied.rows.map((row) => row.status)).toEqual(["rescheduled"]);
  expect(JSON.stringify(applied)).not.toContain("private");
});
