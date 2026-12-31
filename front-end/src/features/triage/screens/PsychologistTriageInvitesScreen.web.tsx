import { useCallback, useEffect, useState } from "react";
import { takeOfficeTarget } from "../../../shared/officeTarget";
import { useAuthStore } from "../../auth/hooks/useAuthStore";
import { Choice, Desk, Empty, Entry, Search, dateText, matches, text } from "./TaskDesk.web";
import { Review, StepForm } from "../../office/Flow.web";
import { Failure, Icon, useResource, useSubmit, useToken } from "../../office/ui.web";
import { createTriageApiClient, type TriageApiClient } from "../api/triageApiClient";
import type {
  IntakeMode,
  IntakeInviteCreateResult,
  IntakeReviewAction,
  IntakeStatus,
  IntakeQueueItem,
} from "../api/types";

const api = createTriageApiClient();
const states: Record<IntakeStatus, string> = {
  submitted: "Para revisar",
  pending_submission: "Aguardando resposta",
  complement_requested: "Complemento pedido",
  approved: "Aprovada",
  rejected: "Recusada",
  expired: "Expirada",
};
const actions: Record<IntakeReviewAction, string> = {
  approve: "Aprovar",
  request_complement: "Pedir complemento",
  reject: "Recusar",
};
const history: Record<string, string> = {
  intake_created: "Convite criado",
  intake_invite_created: "Convite criado",
  intake_opened: "Convite aberto",
  intake_submitted: "Triagem recebida",
  intake_complement_requested: "Complemento solicitado",
  intake_approved: "Triagem aprovada",
  intake_rejected: "Triagem recusada",
};
const modes = { simple_invite: "Convite simples", custom_triage: "Com perguntas" };
const tabs = ["Todas", "A revisar", "Em espera", "Fechadas"];
function group(item: IntakeQueueItem) {
  if (item.status === "submitted") return 1;
  if (item.status === "pending_submission" || item.status === "complement_requested") return 2;
  return 3;
}
function Invite({
  apiClient,
  close,
  done,
}: {
  apiClient: TriageApiClient;
  close: () => void;
  done: (result: IntakeInviteCreateResult) => void;
}) {
  const token = useToken();
  const save = useSubmit();
  const [mode, setMode] = useState<IntakeMode>("simple_invite");
  const [questions, setQuestions] = useState([""]);
  const custom = mode === "custom_triage";
  return (
    <StepForm
      onClose={close}
      busy={save.busy}
      notice={save.notice}
      submitLabel="Criar link privado"
      steps={[
        {
          title: "Qual tipo de convite?",
          help: "O simples coleta os dados de contato. Você também pode incluir suas perguntas.",
          body: (Object.keys(modes) as IntakeMode[]).map((key) => (
            <Choice
              key={key}
              icon={key === "simple_invite" ? "mail-outline" : "chatbubbles-outline"}
              name="mode"
              label={modes[key]}
              testId={"triage-" + key}
              value={key}
              checked={mode === key}
              onChange={() => setMode(key)}
            />
          )),
        },
        {
          title: "Por quanto tempo o link vale?",
          help: "O prazo começa quando você cria o convite. O máximo é 30 dias.",
          body: (
            <label>
              Validade em horas
              <input
                name="hours"
                data-testid="triage-expiry"
                type="number"
                inputMode="numeric"
                required
                min={1}
                max={720}
                defaultValue={72}
              />
            </label>
          ),
        },
        {
          title: "Quer incluir uma mensagem?",
          body: (
            <label>
              Mensagem (opcional)
              <textarea name="message" data-testid="triage-message" maxLength={500} />
            </label>
          ),
        },
        ...(custom
          ? questions.map((question, index) => ({
              title: "O que você quer perguntar?",
              help: "Cada pergunta exige uma resposta. Adicione até 12 perguntas.",
              body: (
                <>
                  <label>
                    Pergunta {index + 1}
                    <textarea
                      data-testid="triage-question"
                      name={"q" + index}
                      value={question}
                      required
                      minLength={3}
                      maxLength={180}
                      onChange={(e) => {
                        const value = e.target.value;
                        setQuestions((old) => old.map((item, i) => (i === index ? value : item)));
                      }}
                    />
                  </label>
                  {index === questions.length - 1 && questions.length < 12 && (
                    <button
                      type="button"
                      disabled={question.trim().length < 3}
                      data-testid="triage-more"
                      onClick={() => setQuestions([...questions, ""])}
                    >
                      <Icon name="add-outline" />
                      Adicionar pergunta
                    </button>
                  )}
                  {questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setQuestions(questions.filter((_, i) => i !== index))}
                    >
                      Remover esta pergunta
                    </button>
                  )}
                </>
              ),
              validate: () =>
                question.trim().length < 3 ? "Escreva ao menos 3 caracteres." : undefined,
            }))
          : []),
        {
          title: "Revise o convite",
          help: "Criar o link não dispara uma mensagem. Compartilhe o link apenas com a pessoa certa.",
          body: (data) => (
            <Review
              rows={[
                ["Tipo", modes[mode]],
                ["Validade", text(data, "hours") + " h"],
                ["Mensagem", text(data, "message")],
                ...(custom
                  ? questions.map((q, i): [string, string] => ["Pergunta " + (i + 1), q.trim()])
                  : []),
              ]}
            />
          ),
          validate: () =>
            custom && questions.some((q) => q.trim().length < 3)
              ? "Volte e complete as perguntas."
              : undefined,
        },
      ]}
      onSubmit={(e, dismiss) => {
        const data = new FormData(e.currentTarget);
        void save.run(async () => {
          const invite = await apiClient.createInvite(token, {
            mode,
            expiresInHours: Number(text(data, "hours")),
            inviteMessage: text(data, "message") || undefined,
            customQuestions: custom
              ? questions.map((prompt) => ({ prompt: prompt.trim(), required: true }))
              : undefined,
          });
          dismiss(() => done(invite));
        }, "");
      }}
    />
  );
}

function Detail({
  id,
  apiClient,
  back,
}: {
  id: string;
  apiClient: TriageApiClient;
  back: () => void;
}) {
  const token = useToken();
  const save = useSubmit();
  const [action, select] = useState<IntakeReviewAction>();
  const result = useResource(
    useCallback(
      async () => ({
        detail: await apiClient.getIntakeDetail(token, id),
        events: await apiClient.getTimelineEvents(token, { intakeId: id, limit: 100 }),
      }),
      [apiClient, token, id],
    ),
  );
  const detail = result.data?.detail;
  let review;
  if (detail && action) {
    const required = action !== "approve";
    review = (
      <StepForm
        busy={save.busy}
        notice={save.notice}
        onClose={() => {
          select(undefined);
          save.reset();
        }}
        submitLabel={actions[action]}
        steps={[
          {
            title:
              action === "approve"
                ? "Quer registrar uma observação?"
                : action === "reject"
                  ? "Qual é o motivo da recusa?"
                  : "O que precisa ser completado?",
            help:
              action === "request_complement"
                ? "A pessoa verá sua orientação ao reabrir o convite."
                : "Esta anotação faz parte da revisão da triagem.",
            body: (
              <label>
                {action === "approve"
                  ? "Observação (opcional)"
                  : action === "reject"
                    ? "Motivo"
                    : "Mensagem para o paciente"}
                <textarea
                  data-testid="triage-note"
                  name="note"
                  required={required}
                  maxLength={500}
                />
              </label>
            ),
            validate: (form) =>
              required && !text(new FormData(form), "note") ? "Preencha este campo." : undefined,
          },
          {
            title: "Confira a decisão",
            body: (data) => (
              <Review
                rows={[
                  ["Pessoa", detail.patientFullName],
                  ["Decisão", actions[action]],
                  ["Registro", text(data, "note")],
                  [
                    "Resultado",
                    action === "approve"
                      ? "Criar cadastro do paciente"
                      : action === "reject"
                        ? "Encerrar esta triagem"
                        : "Aguardar nova resposta",
                  ],
                ]}
              />
            ),
          },
        ]}
        onSubmit={(e, dismiss) => {
          const note = text(new FormData(e.currentTarget), "note");
          void save.run(async () => {
            await apiClient.reviewIntake(token, id, { action, note: note || undefined });
            dismiss(back);
          }, "");
        }}
      />
    );
  }
  return (
    <Desk
      title="Revisar triagem"
      help="Confira as respostas antes de aprovar, pedir um complemento ou encerrar a triagem."
    >
      <div>
        <button onClick={back}>
          <Icon name="arrow-back-outline" />
          Voltar à lista
        </button>
      </div>
      {review}
      {result.error && <Failure message={result.error} again={result.retry} />}
      {!result.error && !detail && <p role="status">Abrindo triagem…</p>}
      {detail && (
        <>
          <div>
            <h2>{detail.patientFullName || "Convite em aberto"}</h2>
            <p>
              {states[detail.status]} · {modes[detail.mode]}
            </p>
          </div>
          {detail.customQuestions.length > 0 && (
            <Review
              rows={detail.customQuestions.map((question) => [
                question.prompt,
                detail.triageAnswers?.[question.questionId] ?? "Sem resposta",
              ])}
            />
          )}
          {detail.complementRequestNote && <p>{detail.complementRequestNote}</p>}
          {detail.reviewNote && <p>{detail.reviewNote}</p>}
          {(detail.status === "submitted" || detail.status === "complement_requested") && (
            <div className="crdesk-actions co-action-group">
              <button
                className="co-primary"
                data-testid="triage-approve"
                onClick={() => select("approve")}
              >
                Aprovar
              </button>
              {detail.status === "submitted" && (
                <button
                  data-testid="triage-complement"
                  onClick={() => select("request_complement")}
                >
                  Pedir complemento
                </button>
              )}
              <button
                className="crdesk-negative"
                data-testid="triage-reject"
                onClick={() => select("reject")}
              >
                Recusar
              </button>
            </div>
          )}
          <h2>Histórico</h2>
          <ol className="crdesk-history">
            {result.data?.events.map((event) => (
              <li key={event.id}>
                <span>
                  {history[event.eventType] ?? "Atualização"} · {dateText(event.createdAt)}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
    </Desk>
  );
}

function Ready({ invite, close }: { invite: IntakeInviteCreateResult; close: () => void }) {
  const [visible, show] = useState(false);
  const [notice, say] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite.inviteLink);
      say("Link copiado.");
    } catch {
      show(true);
      say("Selecione o link para copiar manualmente.");
    }
  };
  return (
    <Desk
      title="Convite pronto"
      help="O link é privado e só aparece aqui. Nenhuma mensagem foi enviada."
    >
      <div className="crdesk-result">
        <strong>{modes[invite.mode]}</strong>
        <p>Válido até {dateText(invite.inviteExpiresAt)}</p>
        {visible && <code>{invite.inviteLink}</code>}
      </div>
      <div className="crdesk-actions co-action-group">
        <button className="co-primary" onClick={copy}>
          <Icon name="copy-outline" />
          Copiar link
        </button>
        <button onClick={() => show(!visible)}>
          {visible ? "Ocultar link" : "Mostrar link privado"}
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      <button onClick={close}>Concluir</button>
    </Desk>
  );
}

export function PsychologistTriageInvitesScreen({
  apiClient = api,
}: {
  apiClient?: TriageApiClient;
}) {
  const token = useToken();
  const owner = useAuthStore((s) => s.profile?.userId);
  const [creating, create] = useState(false);
  const [ready, show] = useState<IntakeInviteCreateResult>();
  const [selected, select] = useState<string>();
  const [filter, setFilter] = useState(0);
  const [query, search] = useState("");
  const queue = useResource(
    useCallback(() => apiClient.getQueue(token), [apiClient, token]),
    true,
    "triage",
  );
  useEffect(() => {
    if (owner) {
      const target = takeOfficeTarget(owner, "intake");
      if (target) select(target);
    }
  }, [owner]);
  const invite = creating && (
    <Invite
      apiClient={apiClient}
      close={() => create(false)}
      done={(invite) => {
        create(false);
        show(invite);
        queue.retry();
      }}
    />
  );
  if (!creating && ready) return <Ready invite={ready} close={() => show(undefined)} />;
  if (!creating && selected)
    return (
      <Detail
        id={selected}
        apiClient={apiClient}
        back={() => {
          select(undefined);
          queue.retry();
        }}
      />
    );
  const all = queue.data ?? [];
  const rows = all
    .filter(
      (item) =>
        (!filter || group(item) === filter) &&
        matches(item.patientFullName ?? "Convite em aberto", query),
    )
    .sort((a, b) => group(a) - group(b));
  return (
    <Desk
      title="Triagens"
      help="Comece com um convite. Abra uma resposta para revisar os dados antes de criar o cadastro."
      refresh={queue.retry}
      action={
        <button className="co-primary" onClick={() => create(true)} data-testid="triage-new">
          <Icon name="add-outline" />
          Novo convite
        </button>
      }
    >
      {invite}
      {queue.error && <Failure message={queue.error} again={queue.retry} />}
      {!queue.data && !queue.error && <p role="status">Carregando triagens…</p>}
      {queue.data &&
        (!all.length ? (
          <Empty
            icon="mail-open-outline"
            title="Seu primeiro convite"
            description="Crie um link para receber os dados de contato e as respostas da pessoa. As triagens vão aparecer aqui."
          />
        ) : (
          <>
            <div className="crdesk-tabs">
              {tabs.map((name, i) => (
                <button key={name} aria-pressed={filter === i} onClick={() => setFilter(i)}>
                  {name}
                  <span>{i ? all.filter((item) => group(item) === i).length : all.length}</span>
                </button>
              ))}
            </div>
            <Search label="Buscar por nome" query={query} change={search} />
            {!rows.length ? (
              <Empty
                icon="search-outline"
                title="Nenhuma triagem encontrada"
                description="Confira o nome ou experimente outro filtro."
                action={
                  <button
                    onClick={() => {
                      search("");
                      setFilter(0);
                    }}
                  >
                    Limpar filtros
                  </button>
                }
              />
            ) : (
              <div className="crdesk-list">
                {rows.map((item) => (
                  <Entry
                    key={item.intakeId}
                    icon={
                      group(item) === 1
                        ? "file-tray-full-outline"
                        : group(item) === 2
                          ? "time-outline"
                          : "checkmark-done-outline"
                    }
                    title={item.patientFullName || "Convite em aberto"}
                    subtitle={
                      modes[item.mode] +
                      " · " +
                      (item.submittedAt
                        ? dateText(item.submittedAt)
                        : "Até " + dateText(item.inviteExpiresAt))
                    }
                    state={states[item.status]}
                    attention={item.status === "submitted"}
                    id={"triage-open-" + item.intakeId}
                    onOpen={() => select(item.intakeId)}
                  />
                ))}
              </div>
            )}
          </>
        ))}
    </Desk>
  );
}
