import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { takeOfficeTarget } from "../../../shared/officeTarget";
import { DateField } from "../../../shared/ui/ClassicDate";
import {
  Button,
  Field,
  Flow,
  Message,
  Page,
  PrivateLink,
  Section,
  Summary,
  ui,
} from "../../../shared/ui/ClassicFlow";
import { useAuthStore } from "../../auth/hooks/useAuthStore";
import {
  createPatientsApiClient,
  type PatientsApiClient,
} from "../../patients/api/patientsApiClient";
import type { PatientListItem } from "../../patients/api/types";
import { createFormsApiClient, type FormsApiClient } from "../api/formsApiClient";
import type {
  ClinicalFormCreatePayload,
  ClinicalFormDetail,
  ClinicalFormListItem,
  ClinicalFormTimelineEvent,
  FormStatus,
  PsychologistFormAction,
} from "../api/types";
import { fieldLabels, PsychologistFormBuilder } from "./PsychologistFormBuilder";

const formsApiClient = createFormsApiClient();
const patientsApiClient = createPatientsApiClient();
interface PsychologistFormsScreenProps {
  apiClient?: FormsApiClient;
  patientsClient?: PatientsApiClient;
}
const statuses: Record<FormStatus, string> = {
  draft: "Rascunho",
  published: "Publicado",
  scheduled: "Agendado",
  assigned: "Enviado",
  opened: "Aberto",
  partial_saved: "Em preenchimento",
  submitted: "Respondido",
  reviewed: "Revisado",
};
const labels = {
  publish: "Publicar",
  send: "Enviar agora",
  schedule: "Agendar envio",
  review: "Marcar como revisado",
  dispatch: "Processar envios pendentes",
};
const success = {
  publish: "Formulário publicado.",
  send: "Formulário enviado.",
  schedule: "Envio agendado.",
  review: "Revisão salva.",
};
const events: Record<string, string> = {
  ...statuses,
  created: "Criado",
  partial_save: "Progresso salvo",
  submit: "Respondido",
  open: "Aberto",
};
function initialDate() {
  const value = new Date(Date.now() + 15 * 60000);
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function answer(value: unknown): string {
  if (value === null || value === undefined || value === "") return "Sem resposta";
  if (Array.isArray(value)) return value.map(answer).join(", ");
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  return typeof value === "object" ? "Formato indisponível" : String(value);
}

export function PsychologistFormsScreen({
  apiClient = formsApiClient,
  patientsClient = patientsApiClient,
}: PsychologistFormsScreenProps) {
  const token = useAuthStore((s) => s.tokens?.accessToken ?? null);
  const userId = useAuthStore((s) => s.profile?.userId ?? "");
  const [patients, setPatients] = useState<PatientListItem[]>([]);
  const [forms, setForms] = useState<ClinicalFormListItem[]>([]);
  const [responses, setResponses] = useState<ClinicalFormDetail[]>([]);
  const [timeline, setTimeline] = useState<ClinicalFormTimelineEvent[]>([]);
  const [detail, setDetail] = useState<ClinicalFormDetail | null>(null);
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);
  const [building, setBuilding] = useState(false);
  const [responseTab, showResponses] = useState(false);
  const [action, setAction] = useState<PsychologistFormAction | "dispatch" | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const generation = useRef(0);
  const clear = () => {
    setError(null);
    setInfo(null);
  };
  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [people, items, received] = await Promise.all([
        patientsClient.list(token),
        apiClient.listForms(token),
        apiClient.listReceivedResponses(token, 200),
      ]);
      setPatients(people);
      setForms(items);
      setResponses(received);
    } catch {
      setError("Não foi possível atualizar a lista. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }, [token, apiClient, patientsClient]);
  const open = useCallback(
    async (id: string) => {
      if (!token) return;
      const request = ++generation.current;
      setError(null);
      setInfo(null);
      setDetail(null);
      setTimeline([]);
      try {
        const current = await apiClient.getForm(token, id);
        if (request !== generation.current || current.id !== id) return;
        setDetail(current);
        const history = await apiClient.listTimelineEvents(token, id, 200);
        if (request === generation.current) setTimeline(history);
      } catch {
        if (request === generation.current)
          setError("Não foi possível abrir os dados do formulário.");
      }
    },
    [token, apiClient],
  );
  useEffect(() => {
    void loadData();
  }, [loadData]);
  useEffect(() => {
    if (token && userId) {
      const id = takeOfficeTarget(userId, "form");
      if (id) void open(id);
    }
  }, [token, userId, open]);

  const mutate = async (operation: () => Promise<void>) => {
    if (!token || lock.current) return;
    lock.current = true;
    setBusy(true);
    clear();
    try {
      await operation();
    } catch {
      setError("Não foi possível confirmar a ação. Confira a conexão antes de repetir.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const reload = async (current: ClinicalFormDetail, message: string) => {
    ++generation.current;
    setDetail(current);
    setTimeline([]);
    setInfo(message);
    setAction(null);
    setBuilding(false);
    await loadData();
    try {
      if (token) setTimeline(await apiClient.listTimelineEvents(token, current.id, 200));
    } catch {
      setError("O histórico não pôde ser atualizado.");
    }
  };
  const create = async (payload: ClinicalFormCreatePayload) => {
    if (!token) return;
    const result = await apiClient.createForm(token, payload);
    setLink({ id: result.id, url: result.patientAccessLink });
    await reload(result, "Rascunho salvo. Ainda não foi enviado.");
  };
  const begin = (kind: typeof action) => {
    clear();
    setAction(kind);
    setReviewing(false);
    setNote(kind === "review" ? (detail?.reviewNote ?? "") : "");
    const [day, hour] = initialDate().split("T");
    setDate(day);
    setTime(hour);
  };
  const scheduled = new Date(date + "T" + time);
  const needsInput = action === "schedule" || action === "review";
  const submit = async () => {
    if (!action || !token) return;
    if (action === "dispatch") {
      const result = await apiClient.runDispatchScheduler(token);
      setAction(null);
      setInfo(result.dispatched + " envios concluídos de " + result.processed + " processados.");
      await loadData();
      return;
    }
    if (!detail) return;
    const result = await apiClient.applyPsychologistAction(token, detail.id, {
      action,
      ...(action === "schedule" ? { scheduledSendAt: scheduled.toISOString() } : {}),
      ...(action === "review" ? { reviewNote: note.trim() || undefined } : {}),
    });
    await reload(result, success[action]);
  };
  const advance = () => {
    if (
      action === "schedule" &&
      (!Number.isFinite(scheduled.getTime()) || scheduled.getTime() <= Date.now())
    ) {
      setReviewing(false);
      setError("Escolha uma data e um horário futuros.");
      return;
    }
    if (needsInput && !reviewing) {
      clear();
      setReviewing(true);
      return;
    }
    void mutate(submit);
  };
  if (building)
    return (
      <PsychologistFormBuilder
        patients={patients}
        save={(payload) => void mutate(() => create(payload))}
        close={() => {
          setBuilding(false);
          clear();
        }}
        busy={busy}
        failure={error}
        clearFailure={() => setError(null)}
      />
    );
  if (action) {
    const input = needsInput && !reviewing;
    return (
      <Page step={action + String(reviewing)}>
        <Flow
          id="form-action"
          title={
            input
              ? action === "schedule"
                ? "Quando enviar?"
                : "Qual é a nota de revisão?"
              : "Confirme a ação"
          }
          help={
            action === "dispatch"
              ? "Esta ação processa todos os envios vencidos do consultório."
              : action === "publish"
                ? "Publicar prepara o formulário. O envio é uma ação separada."
                : action === "review"
                  ? "A nota é interna do consultório."
                  : "Confira os dados da pessoa antes de confirmar."
          }
          step={reviewing ? 2 : 1}
          total={needsInput ? 2 : 1}
          busy={busy}
          dirty={needsInput}
          close={() => begin(null)}
          next={advance}
          back={
            reviewing
              ? () => {
                  clear();
                  setReviewing(false);
                }
              : undefined
          }
          nextLabel={input ? "Revisar" : labels[action]}
          nextID={input ? undefined : "form-action-confirm"}
          error={error}
        >
          {action === "dispatch" ? (
            <Text style={ui.text}>
              Enviar todos os formulários do consultório cujo horário já chegou?
            </Text>
          ) : null}
          {detail ? (
            <View style={ui.mutedBox}>
              <Text style={ui.heading}>{detail.patientName}</Text>
              <Text style={ui.text}>{detail.title}</Text>
            </View>
          ) : null}
          {action === "schedule" ? (
            input ? (
              <>
                <View style={ui.row}>
                  <DateField
                    kind="date"
                    label="Data"
                    testID="form-schedule-date"
                    value={date}
                    onChange={setDate}
                  />
                  <DateField
                    kind="time"
                    label="Hora local"
                    testID="form-schedule-time"
                    value={time}
                    onChange={setTime}
                  />
                </View>
              </>
            ) : (
              <Summary label="Envio em hora local" value={scheduled.toLocaleString("pt-BR")} />
            )
          ) : null}
          {action === "review" ? (
            input ? (
              <Field
                label="Nota interna (opcional)"
                multiline
                maxLength={1000}
                testID="form-review-note"
                value={note}
                onChangeText={setNote}
              />
            ) : (
              <Summary label="Nota interna" value={note.trim() || "Sem nota"} />
            )
          ) : null}
          {action === "send" ? (
            <Summary
              label="Envio"
              value={detail?.status === "scheduled" ? "Agora, em vez do horário agendado" : "Agora"}
            />
          ) : null}
        </Flow>
      </Page>
    );
  }
  const items = responseTab ? responses : forms;
  return (
    <Page step={detail?.id ?? "list"}>
      <Message error={error} info={info} />
      {detail ? (
        <View style={ui.card}>
          <Button
            label="Voltar à lista"
            disabled={busy}
            onPress={() => {
              ++generation.current;
              setDetail(null);
              clear();
            }}
          />
          <Section
            title={detail.title}
            help="Confira as perguntas e acompanhe cada resposta neste formulário."
          />
          <Text style={ui.heading}>{detail.patientName}</Text>
          <Text style={ui.meta}>{statuses[detail.status]}</Text>
          {detail.scheduledSendAt && detail.status === "scheduled" ? (
            <Text style={ui.text}>{new Date(detail.scheduledSendAt).toLocaleString("pt-BR")}</Text>
          ) : null}
          {detail.status === "submitted" || detail.status === "reviewed" ? (
            <Button
              label={detail.status === "submitted" ? "Revisar respostas" : "Editar revisão"}
              testID={"form-review-" + detail.id}
              onPress={() => begin("review")}
              disabled={busy}
            />
          ) : (
            <>
              <Button
                label={
                  ["assigned", "opened", "partial_saved"].includes(detail.status)
                    ? "Reenviar"
                    : "Enviar agora"
                }
                testID={"form-send-" + detail.id}
                primary
                onPress={() => begin("send")}
                disabled={busy}
              />
              {["draft", "published", "scheduled"].includes(detail.status) ? (
                <Button
                  label="Agendar envio"
                  testID={"form-schedule-" + detail.id}
                  onPress={() => begin("schedule")}
                  disabled={busy}
                />
              ) : null}
              {detail.status === "draft" ? (
                <Button
                  label="Publicar"
                  testID={"form-publish-" + detail.id}
                  onPress={() => begin("publish")}
                  disabled={busy}
                />
              ) : null}
            </>
          )}
          {detail.subtitle ? <Text style={ui.meta}>{detail.subtitle}</Text> : null}
          {detail.header ? <Text style={ui.text}>{detail.header}</Text> : null}
          {detail.sections.map((section) => (
            <View key={section.sectionId} style={ui.group}>
              <Text style={ui.heading}>{section.title}</Text>
              {section.description ? <Text style={ui.meta}>{section.description}</Text> : null}
              {section.questions.map((question) => (
                <Summary
                  key={question.questionId}
                  label={question.label}
                  value={
                    detail.responseData
                      ? answer(detail.responseData[question.questionId])
                      : fieldLabels[question.fieldType]
                  }
                />
              ))}
            </View>
          ))}
          <Summary label="Nota de revisão" value={detail.reviewNote} />
          <Text style={ui.heading}>Histórico</Text>
          {!timeline.length ? (
            <Text style={ui.meta}>Ainda não há registros.</Text>
          ) : (
            timeline.map((event) => (
              <Text key={event.id} style={ui.meta}>
                {events[event.eventType] ?? "Atualização"} ·{" "}
                {new Date(event.createdAt).toLocaleString("pt-BR")}
              </Text>
            ))
          )}
          {link?.id === detail.id ? (
            <PrivateLink label="link privado do paciente" link={link.url} />
          ) : null}
        </View>
      ) : (
        <>
          <Button
            label="Novo formulário"
            primary
            testID="forms-new"
            onPress={() => {
              ++generation.current;
              clear();
              setBuilding(true);
            }}
            disabled={busy || loading}
          />
          <View style={ui.card}>
            <Section
              title="Acompanhamento"
              help="Abra um formulário para enviar, agendar ou conferir as respostas."
            />
            <View style={ui.row}>
              <Button label="Todos" selected={!responseTab} onPress={() => showResponses(false)} />
              <Button
                label="Respondidos"
                selected={responseTab}
                onPress={() => showResponses(true)}
              />
            </View>
            {loading ? <Text style={ui.meta}>Carregando…</Text> : null}
            {!loading && !items.length ? (
              <Text style={ui.meta}>
                {responseTab ? "Ainda não há respostas." : "Nenhum formulário criado."}
              </Text>
            ) : null}
            {items.map((form) => (
              <View key={form.id} style={ui.line} testID={"form-item-" + form.id}>
                <Text style={ui.heading}>{form.title}</Text>
                <Text style={ui.text}>{form.patientName}</Text>
                <Text style={ui.meta}>
                  {statuses[form.status]}
                  {form.submittedAt
                    ? " · " + new Date(form.submittedAt).toLocaleString("pt-BR")
                    : ""}
                </Text>
                <Button
                  label="Abrir"
                  accessibleName={"Abrir " + form.title + " de " + form.patientName}
                  testID={"form-open-" + form.id}
                  onPress={() => void open(form.id)}
                />
              </View>
            ))}
            <Button
              label="Atualizar lista"
              disabled={loading}
              onPress={() => {
                clear();
                void loadData();
              }}
            />
            <Button
              label={labels.dispatch}
              testID="forms-dispatch"
              disabled={busy}
              onPress={() => begin("dispatch")}
            />
          </View>
        </>
      )}
    </Page>
  );
}
