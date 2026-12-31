import type { SessionTimelineEvent } from "../sessions/api/types";
import { localTime } from "./dates";

const kinds = {
  patient_profile_created: ["Cadastro criado", "person-add-outline", "profile"],
  patient_activated: ["Cadastro ativado", "person-add-outline", "profile"],
  patient_profile_updated: ["Cadastro atualizado", "pencil-outline", "profile"],
  patient_profile_overwritten: ["Cadastro substituído", "pencil-outline", "profile"],
  patient_profile_archived: ["Cadastro arquivado", "archive-outline", "profile"],
  intake_approved: ["Triagem aprovada", "file-tray-outline", "profile"],
  session_created: ["Consulta agendada", "calendar-outline", "visit"],
  session_series_created: ["Série agendada", "calendar-outline", "visit"],
  session_confirmed: ["Consulta confirmada", "checkmark-circle-outline", "done"],
  session_confirmed_by_patient: ["Paciente confirmou", "checkmark-circle-outline", "done"],
  session_confirmed_by_psychologist: ["Profissional confirmou", "checkmark-circle-outline", "done"],
  session_declined_by_patient: ["Paciente recusou", "close-circle-outline", "alert"],
  session_observation_added: ["Observação do paciente", "chatbubble-outline", "visit"],
  session_absence_justified: ["Justificativa de falta", "chatbubble-outline", "visit"],
  session_rescheduled: ["Consulta reagendada", "swap-horizontal-outline", "visit"],
  session_canceled: ["Consulta cancelada", "close-circle-outline", "alert"],
  session_no_show: ["Falta registrada", "person-remove-outline", "alert"],
  session_completed: ["Consulta realizada", "checkmark-circle-outline", "done"],
  session_reminders_scheduled: ["Lembretes programados", "time-outline", "profile"],
  session_reminder_sent: ["Lembrete enviado", "time-outline", "profile"],
  payment_updated: ["Pagamento atualizado", "wallet-outline", "done"],
} as const;

const modalities = { online: "Online", presential: "Presencial", hybrid: "Híbrida" };

// Never render free-text audit fields, raw payloads or prior profiles. A visit's
// private observations are only available in its own authorized detail.
export function historyEntry(
  { id, createdAt, actorType, eventType, payload }: SessionTimelineEvent,
  tz: string,
) {
  if (!Object.hasOwn(kinds, eventType) || !Number.isFinite(Date.parse(createdAt))) return null;
  const [title, icon, tone] = kinds[eventType as keyof typeof kinds];
  const actor =
    actorType === "patient"
      ? "Paciente"
      : actorType === "psychologist"
        ? "Profissional"
        : "Sistema";
  const [day, time] = localTime(createdAt, tz).split("T");
  const detail: string[] = [];
  function addDate(label: string, stamp: unknown) {
    if (typeof stamp !== "string" || !Number.isFinite(Date.parse(stamp))) return;
    const [day, time] = localTime(stamp, tz).split("T");
    detail.push(label + " · " + day.split("-").reverse().join("/") + " às " + time);
  }
  if (eventType === "session_rescheduled") {
    addDate("Antes", payload.old_start_at);
    addDate("Depois", payload.new_start_at);
  } else {
    addDate("Consulta", payload.scheduled_start_at);
  }
  const mode = payload.location_mode;
  if (typeof mode === "string" && Object.hasOwn(modalities, mode))
    detail.push(modalities[mode as keyof typeof modalities]);
  if (eventType === "payment_updated") {
    if (typeof payload.amount_cents === "number" && Number.isInteger(payload.amount_cents)) {
      detail.push(
        (payload.amount_cents / 100).toLocaleString("pt-BR", {
          style: "currency",
          currency: "BRL",
        }),
      );
    }
    if (typeof payload.paid === "boolean") detail.push(payload.paid ? "Pago" : "Sem pagamento");
  }
  if (eventType === "session_declined_by_patient") detail.push("A recusa não cancela o horário.");
  if (["session_absence_justified", "session_observation_added"].includes(eventType))
    detail.push("Disponível no detalhe da consulta.");
  return { id, createdAt, actor, day, time, title, icon, tone, detail };
}

export type HistoryEntry = NonNullable<ReturnType<typeof historyEntry>>;
