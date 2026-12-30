import { useCallback, useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { takeOfficeTarget } from "../../../shared/officeTarget";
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
import { createTriageApiClient, type TriageApiClient } from "../api/triageApiClient";
import type {
  IntakeDetail,
  IntakeInviteCreateResult,
  IntakeMode,
  IntakeQueueItem,
  IntakeReviewAction,
  IntakeStatus,
  TimelineEvent,
} from "../api/types";

const triageApiClient = createTriageApiClient();
const statuses: Record<IntakeStatus, string> = {
  pending_submission: "Aguardando resposta",
  submitted: "Recebida",
  complement_requested: "Aguardando complemento",
  approved: "Aprovada",
  rejected: "Recusada",
  expired: "Expirada",
};
const modes: Record<IntakeMode, string> = {
  simple_invite: "Convite simples",
  custom_triage: "Com perguntas",
};
const decisions: Record<IntakeReviewAction, string> = {
  approve: "Aprovar",
  request_complement: "Pedir complemento",
  reject: "Recusar",
};
const eventLabels: Record<string, string> = {
  intake_created: "Convite criado",
  intake_invite_created: "Convite criado",
  intake_opened: "Convite aberto",
  intake_submitted: "Triagem recebida",
  intake_complement_requested: "Complemento solicitado",
  intake_approved: "Triagem aprovada",
  intake_rejected: "Triagem recusada",
};
const guide = {
  mode: [
    "Qual tipo de convite?",
    "O convite simples coleta os dados básicos. Você também pode incluir perguntas.",
  ],
  expiry: [
    "Por quanto tempo o link vale?",
    "A validade começa na criação. Escolha de 1 a 720 horas.",
  ],
  message: ["Quer incluir uma mensagem?", "O texto aparece ao abrir o convite."],
  question: [
    "O que você quer perguntar?",
    "Cada pergunta exige uma resposta. Você pode incluir até 12.",
  ],
  review: ["Revise o convite", "O link é privado. Criá-lo não envia uma mensagem."],
};
type Step = keyof typeof guide;

export function PsychologistTriageInvitesScreen({
  apiClient = triageApiClient,
}: {
  apiClient?: TriageApiClient;
}) {
  const token = useAuthStore((s) => s.tokens?.accessToken ?? null);
  const userId = useAuthStore((s) => s.profile?.userId ?? "");
  const [mode, setMode] = useState<IntakeMode>("simple_invite");
  const [hours, setHours] = useState("72");
  const [message, setMessage] = useState("");
  const [questions, setQuestions] = useState([""]);
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState<Step | null>(null);
  const [queue, setQueue] = useState<IntakeQueueItem[]>([]);
  const [detail, setDetail] = useState<IntakeDetail | null>(null);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [decision, setDecision] = useState<IntakeReviewAction | null>(null);
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [created, setCreated] = useState<IntakeInviteCreateResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const request = useRef(0);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      setQueue(await apiClient.getQueue(token));
    } catch {
      setError("Não foi possível atualizar as triagens.");
    } finally {
      setLoading(false);
    }
  }, [token, apiClient]);
  const open = useCallback(
    async (id: string) => {
      if (!token) return;
      const version = ++request.current;
      setError(null);
      setInfo(null);
      setEvents([]);
      try {
        const item = await apiClient.getIntakeDetail(token, id);
        if (request.current !== version || item.intakeId !== id) return;
        setDetail(item);
        const history = await apiClient.getTimelineEvents(token, { intakeId: id, limit: 100 });
        if (request.current === version) setEvents(history);
      } catch {
        if (request.current === version) setError("Não foi possível abrir os dados da triagem.");
      }
    },
    [token, apiClient],
  );
  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);
  useEffect(() => {
    if (token && userId) {
      const id = takeOfficeTarget(userId, "intake");
      if (id) void open(id);
    }
  }, [token, userId, open]);

  const go = (to: Step | null) => {
    setStep(to);
    setError(null);
    setInfo(null);
  };
  const reset = () => {
    setMode("simple_invite");
    setHours("72");
    setMessage("");
    setQuestions([""]);
    setIndex(0);
    go(null);
  };
  const edit = (i: number) => {
    setIndex(i);
    go("question");
  };
  const path: Step[] = ["mode", "expiry", "message"];
  if (mode === "custom_triage") path.push("question");
  path.push("review");
  const position = step ? path.indexOf(step) : 0;
  const perform = async (operation: () => Promise<void>) => {
    if (!token || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await operation();
      await loadQueue();
    } catch {
      setError("Não foi possível confirmar a ação. Confira a conexão e tente novamente.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const create = async () => {
    if (!token) return;
    const result = await apiClient.createInvite(token, {
      mode,
      expiresInHours: Number(hours),
      inviteMessage: message.trim() || undefined,
      customQuestions:
        mode === "custom_triage"
          ? questions.map((prompt) => ({ prompt: prompt.trim(), required: true }))
          : undefined,
    });
    reset();
    setCreated(result);
  };
  const advance = () => {
    if (step === "expiry" && (!/^\d+$/.test(hours) || Number(hours) < 1 || Number(hours) > 720)) {
      setError("Use de 1 a 720 horas inteiras.");
      return;
    }
    if (step === "question" && questions[index].trim().length < 3) {
      setError("Escreva pelo menos 3 caracteres.");
      return;
    }
    if (step === "review") {
      const invalid = questions.findIndex((item) => item.trim().length < 3);
      if (mode === "custom_triage" && invalid >= 0) {
        edit(invalid);
        setError("Complete a pergunta antes de criar o link.");
        return;
      }
      void perform(create);
      return;
    }
    go(path[position + 1]);
  };
  const startReview = (action: IntakeReviewAction | null) => {
    setDecision(action);
    setNote("");
    setConfirm(false);
    setError(null);
    setInfo(null);
  };
  const review = async () => {
    if (!detail || !decision || !token) return;
    await apiClient.reviewIntake(token, detail.intakeId, {
      action: decision,
      note: note.trim() || undefined,
    });
    ++request.current;
    setDetail(null);
    startReview(null);
    setInfo("Decisão registrada.");
  };
  const choose = () => {
    if (decision !== "approve" && !note.trim()) {
      setError("Escreva uma orientação ou um motivo.");
      return;
    }
    if (!confirm) {
      setError(null);
      setConfirm(true);
      return;
    }
    void perform(review);
  };
  if (step)
    return (
      <Page step={step + index}>
        <Flow
          id="triage"
          title={guide[step][0]}
          help={guide[step][1]}
          step={position + 1}
          total={path.length}
          close={reset}
          busy={busy}
          error={error}
          back={position ? () => go(path[position - 1]) : undefined}
          next={advance}
          nextLabel={
            step === "review" ? "Criar link privado" : step === "question" ? "Revisar" : undefined
          }
          nextID={step === "review" ? "triage-create" : undefined}
          dirty={
            step !== "mode" ||
            mode !== "simple_invite" ||
            hours !== "72" ||
            !!message ||
            !!questions[0]
          }
        >
          {step === "mode"
            ? (Object.keys(modes) as IntakeMode[]).map((key) => (
                <Button
                  key={key}
                  selected={mode === key}
                  label={modes[key]}
                  onPress={() => setMode(key)}
                  testID={"triage-" + key}
                />
              ))
            : null}
          {step === "expiry" ? (
            <Field
              label="Validade em horas"
              keyboardType="number-pad"
              testID="triage-expiry"
              maxLength={3}
              value={hours}
              onChangeText={setHours}
            />
          ) : null}
          {step === "message" ? (
            <Field
              label="Mensagem (opcional)"
              maxLength={500}
              testID="triage-message"
              value={message}
              multiline
              onChangeText={setMessage}
            />
          ) : null}
          {step === "question" ? (
            <>
              <Field
                label={"Pergunta " + (index + 1)}
                value={questions[index]}
                testID="triage-question"
                maxLength={180}
                onChangeText={(value) =>
                  setQuestions((items) => items.map((item, i) => (i === index ? value : item)))
                }
                multiline
              />
              {questions.length > 1 ? (
                <Button
                  label="Remover esta pergunta"
                  onPress={() => {
                    setQuestions(questions.filter((_, i) => i !== index));
                    setIndex(0);
                    go("review");
                  }}
                />
              ) : null}
            </>
          ) : null}
          {step === "review" ? (
            <>
              <Summary label="Convite" value={modes[mode]} edit={() => go("mode")} />
              <Summary
                label="Validade"
                value={Number(hours) === 1 ? "1 hora" : hours + " horas"}
                edit={() => go("expiry")}
              />
              <Summary
                label="Mensagem"
                value={message.trim() || "Sem mensagem"}
                edit={() => go("message")}
              />
              {mode === "custom_triage" ? (
                <>
                  {questions.map((question, i) => (
                    <Summary
                      key={i}
                      label={"Pergunta " + (i + 1)}
                      value={question}
                      edit={() => edit(i)}
                    />
                  ))}
                  {questions.length < 12 ? (
                    <Button
                      label="Adicionar pergunta"
                      onPress={() => {
                        setQuestions([...questions, ""]);
                        edit(questions.length);
                      }}
                      testID="triage-more"
                      disabled={busy}
                    />
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
        </Flow>
      </Page>
    );
  if (detail && decision)
    return (
      <Page step={String(confirm)}>
        <Flow
          id="triage-review"
          title={
            confirm
              ? "Confira a decisão"
              : decision === "request_complement"
                ? "O que precisa ser completado?"
                : decision === "reject"
                  ? "Qual é o motivo da recusa?"
                  : "Quer registrar uma observação?"
          }
          help={
            decision === "approve"
              ? "A aprovação cria o cadastro do paciente no consultório."
              : decision === "request_complement"
                ? "A pessoa verá sua orientação ao reabrir a triagem."
                : "A recusa encerra a triagem. Registre o motivo."
          }
          step={confirm ? 2 : 1}
          total={2}
          close={() => startReview(null)}
          dirty={!!note}
          busy={busy}
          error={error}
          back={confirm ? () => setConfirm(false) : undefined}
          next={choose}
          nextLabel={confirm ? decisions[decision] : "Revisar"}
        >
          <Text style={ui.heading}>{detail.patientFullName}</Text>
          {confirm ? (
            <>
              <Summary label="Decisão" value={decisions[decision]} />
              <Summary label="Registro" value={note.trim() || "Sem observação"} />
            </>
          ) : (
            <Field
              label={
                decision === "request_complement"
                  ? "Mensagem para o paciente"
                  : decision === "reject"
                    ? "Motivo"
                    : "Observação (opcional)"
              }
              value={note}
              testID="triage-note"
              maxLength={500}
              onChangeText={setNote}
              multiline
            />
          )}
        </Flow>
      </Page>
    );
  return (
    <Page step={detail?.intakeId ?? "list"}>
      <Message error={error} info={info} />
      {detail ? (
        <View style={ui.card}>
          <Button
            label="Voltar à lista"
            onPress={() => {
              ++request.current;
              setDetail(null);
              setError(null);
            }}
          />
          <Section
            title={detail.patientFullName || "Aguardando resposta"}
            help="Leia as respostas antes de registrar sua decisão."
          />
          <Text style={ui.meta}>{statuses[detail.status]}</Text>
          {detail.customQuestions.map((question) => (
            <Summary
              key={question.questionId}
              label={question.prompt}
              value={detail.triageAnswers?.[question.questionId] || "Sem resposta"}
            />
          ))}
          <Summary label="Revisão" value={detail.reviewNote} />
          <Summary label="Complemento solicitado" value={detail.complementRequestNote} />
          {detail.status === "submitted" || detail.status === "complement_requested" ? (
            <>
              <Button
                primary
                label="Aprovar"
                testID="triage-approve"
                onPress={() => startReview("approve")}
              />
              {detail.status === "submitted" ? (
                <Button
                  label="Pedir complemento"
                  testID="triage-complement"
                  onPress={() => startReview("request_complement")}
                />
              ) : null}
              <Button
                label="Recusar"
                testID="triage-reject"
                onPress={() => startReview("reject")}
              />
            </>
          ) : null}
          <Text style={ui.heading}>Histórico</Text>
          {events.length ? (
            events.map((event) => (
              <Text key={event.id} style={ui.meta}>
                {eventLabels[event.eventType] ?? "Atualização"} ·{" "}
                {new Date(event.createdAt).toLocaleString("pt-BR")}
              </Text>
            ))
          ) : (
            <Text style={ui.meta}>Nenhum evento.</Text>
          )}
        </View>
      ) : (
        <>
          {created ? (
            <View style={ui.card}>
              <Section
                title="Convite pronto"
                help="O link dá acesso à triagem. Só o compartilhe com a pessoa certa."
              />
              <Text style={ui.meta}>
                Válido até {new Date(created.inviteExpiresAt).toLocaleString("pt-BR")}
              </Text>
              <PrivateLink label="link privado" link={created.inviteLink} />
              <Button label="Concluir" onPress={() => setCreated(null)} />
            </View>
          ) : (
            <Button
              label="Novo convite"
              testID="triage-new"
              primary
              disabled={busy}
              onPress={() => {
                ++request.current;
                go("mode");
              }}
            />
          )}
          <View style={ui.card}>
            <Section
              title="Fila de triagens"
              help="Abra uma triagem para revisar as respostas ou pedir um complemento."
            />
            <Button
              label="Atualizar"
              disabled={loading}
              onPress={() => {
                setError(null);
                void loadQueue();
              }}
            />
            {loading ? <Text style={ui.meta}>Carregando…</Text> : null}
            {!loading && !queue.length ? (
              <Text style={ui.meta}>Nenhuma triagem recebida.</Text>
            ) : null}
            {queue.map((item) => (
              <View key={item.intakeId} style={ui.line}>
                <Text style={ui.heading}>{item.patientFullName ?? "Aguardando resposta"}</Text>
                <Text style={ui.meta}>
                  {modes[item.mode]} · {statuses[item.status]}
                </Text>
                <Button
                  label="Abrir triagem"
                  testID={"triage-open-" + item.intakeId}
                  onPress={() => void open(item.intakeId)}
                />
              </View>
            ))}
          </View>
        </>
      )}
    </Page>
  );
}
