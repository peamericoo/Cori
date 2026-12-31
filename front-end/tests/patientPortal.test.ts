import {
  clinicDate,
  monthGrid,
  patientOptions,
  visitLabel,
  partition,
  webKey,
  guideIndex,
} from "../src/features/portal/model";

const slots = ["2027-02-02T02:30:00Z", "2027-02-02T03:30:00Z", "2027-02-02T04:30:00Z"].map(
  (scheduled_start_at) => ({ scheduled_start_at, scheduled_end_at: scheduled_start_at }),
);
test("consultório define o dia mesmo antes da meia-noite local", () => {
  expect(slots.map((slot) => clinicDate(slot.scheduled_start_at, "America/Sao_Paulo"))).toEqual([
    "2027-02-01",
    "2027-02-02",
    "2027-02-02",
  ]);
});
const proposal = {
  id: "fake",
  status: "rescheduled",
  location_mode: "online",
  updated_at: "2027-02-01T10:00:00Z",
  scheduled_start_at: "2027-02-01T14:00:00Z",
  scheduled_end_at: "2027-02-01T14:50:00Z",
};
test("resposta se limita à proposta futura atual, sem cancelar nem mover a consulta", () => {
  const before = Date.parse(proposal.scheduled_start_at) - 1;
  expect(patientOptions(proposal, before)).toEqual(["confirm", "decline"]);
  expect(patientOptions({ ...proposal, patient_response: "declined" }, before)).toEqual([
    "observe",
  ]);
  expect(visitLabel({ ...proposal, patient_response: "declined" })).toBe("Horário recusado");
  expect(patientOptions({ ...proposal, status: "confirmed" }, before)).toEqual(["observe"]);
  expect(patientOptions(proposal, before + 1)).toEqual([]);
});
test("uma justificativa apenas depois do término, sem alterar o registro de presença", () => {
  const after = Date.parse(proposal.scheduled_end_at) + 1;
  for (const status of ["canceled", "completed"]) {
    expect(patientOptions({ ...proposal, status }, after)).toEqual([]);
  }
  for (const status of ["no_show", "scheduled", "confirmed", "rescheduled"]) {
    expect(patientOptions({ ...proposal, status }, after)).toEqual(["justify_absence"]);
    expect(
      patientOptions({ ...proposal, status, absence_justified_at: "2027-02-02" }, after),
    ).toEqual([]);
  }
});
test("a próxima consulta exclui canceladas e concluídas", () => {
  const visits = slots.map((slot, i) => ({
    ...slot,
    status: ["canceled", "completed", "rescheduled"][i],
    id: String(i),
    updated_at: "x",
    location_mode: "online",
  }));
  expect(partition(visits, 0).future.map((v) => v.id)).toEqual(["2"]);
  expect(partition(visits, Date.parse("2028-01-01")).history.map((v) => v.id)).toEqual([
    "2",
    "1",
    "0",
  ]);
});
test("estado do guia inválido reinicia, conclusão é distinta da pausa", () => {
  expect([null, "-1", "3", "1.5", "done", "55"].map((v) => guideIndex(v, 6))).toEqual([
    0, 0, 3, 0, 6, 0,
  ]);
});
test("chave pública Web Push deve ser um ponto P-256 não comprimido", () => {
  expect(() => webKey("AA")).toThrow();
  expect(
    webKey(
      btoa("\x04" + "\xff".repeat(64))
        .replace(/\//g, "_")
        .replace(/=/g, ""),
    ),
  ).toHaveLength(65);
});

test("mês do consultório inclui ano bissexto e troca de ano sem depender do relógio do celular", () => {
  expect(clinicDate("2028-03-01T01:00:00Z", "America/Sao_Paulo")).toBe("2028-02-29");
  expect(monthGrid("2028-02", 0).days).toHaveLength(29);
  expect(monthGrid("2028-01", -1).key).toBe("2027-12");
  expect(monthGrid("2027-12", 1).key).toBe("2028-01");
  expect(monthGrid("2028-02", 0).offset).toBe(1);
});
