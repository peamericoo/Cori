import { useCallback, useEffect, useRef, useState } from "react";
import { takeOfficeTarget } from "../../../shared/officeTarget";
import { useAuthStore } from "../../auth/hooks/useAuthStore";
import { sessionDrafts } from "../../auth/storage/authSessionStorage";
import { Review, StepForm } from "../../office/Flow.web";
import {
  Failure,
  Go,
  Icon,
  useResource,
  useSubmit,
  useToken,
  type IconName,
} from "../../office/ui.web";
import {
  createPatientsApiClient,
  type PatientsApiClient,
} from "../../patients/api/patientsApiClient";
import type { PatientListItem } from "../../patients/api/types";
import { createActivitiesApiClient, type ActivitiesApiClient } from "../api/activitiesApiClient";
import {
  createActivityTemplatesApiClient,
  type ActivityTemplatesApiClient,
  ActivityTemplatesApiError,
} from "../api/activityTemplatesApiClient";
import type {
  ActivityTemplateListItem,
  ActivityTemplateCreatePayload,
  ActivityTemplateAssignPayload,
  ActivityType,
  ActivityStatus,
  ActivityRecurrenceRule,
} from "../api/types";
import { Choice, Desk, Empty, Entry, Search, dateText, matches, text } from "./TaskDesk.web";

const templatesApi = createActivityTemplatesApiClient();
const patientsApi = createPatientsApiClient();
const activitiesApi = createActivitiesApiClient();
const kinds: Record<ActivityType, [string, IconName]> = {
  simple_task: ["Tarefa simples", "checkmark-done-outline"],
  guided_meditation: ["Meditação guiada", "leaf-outline"],
  habit: ["Hábito", "repeat-outline"],
  document_reading: ["Leitura ou documento", "document-text-outline"],
};
const states: Record<ActivityStatus, string> = {
  assigned: "Enviada",
  opened: "Aberta",
  in_progress: "Em andamento",
  paused: "Pausada",
  overdue: "Em atraso",
  scheduled: "Agendada",
  completed: "Concluída",
  canceled: "Cancelada",
};
const frequencies: Record<ActivityRecurrenceRule, string> = {
  none: "Não repetir",
  daily: "Diariamente",
  weekly: "Semanalmente",
};
const days = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const tabs = ["Em curso", "Encerradas", "Modelos"];
const queueKey = "cori:activities:web-queue:v1";
type Job = {
  id: string;
  templateId?: string;
  template: ActivityTemplateCreatePayload;
  assignment: ActivityTemplateAssignPayload;
  stored: boolean;
};

async function deliver(client: ActivityTemplatesApiClient, token: string, item: Job) {
  if (!item.stored) {
    const saved = item.templateId
      ? await client.updateTemplate(token, item.templateId, item.template)
      : await client.createTemplate(token, item.template);
    item.templateId = saved.id;
    item.stored = true;
  }
  if (!item.templateId) throw new Error("Modelo indisponível.");
  await client.assignTemplate(token, item.templateId, item.assignment, item.id);
}

function localDefault(daysAhead: number) {
  const date = new Date();
  if (daysAhead) {
    date.setDate(date.getDate() + daysAhead);
    date.setHours(18, 0, 0, 0);
  } else date.setMinutes(date.getMinutes() + 30);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function Builder({
  model,
  people,
  client,
  close,
  done,
}: {
  model: ActivityTemplateListItem | null;
  people: PatientListItem[];
  client: ActivityTemplatesApiClient;
  close: () => void;
  done: (item?: Job) => void;
}) {
  const save = useSubmit();
  const token = useToken();
  const [type, setType] = useState<ActivityType>(model?.activityType ?? "simple_task");
  const [patientId, pick] = useState("");
  const [search, filter] = useState("");
  const [scheduled, schedule] = useState(false);
  const oldRule = model?.configuration.recurrence_rule;
  const [rule, repeat] = useState<ActivityRecurrenceRule>(
    oldRule === "daily" || oldRule === "weekly" ? oldRule : "none",
  );
  const preferred = model?.configuration.recurrence_weekdays;
  const patient = people.find((p) => p.id === patientId);
  const visible = people.filter((p) => matches(p.fullName + " " + (p.preferredName ?? ""), search));
  const target = useRef(model?.id);
  const [deliveryId] = useState(() => crypto.randomUUID());
  const [due] = useState(() => localDefault(1));
  const [send] = useState(() => localDefault(0));
  const validateSend = (data: FormData) => {
    const deadline = new Date(text(data, "due")).getTime();
    const when = scheduled ? new Date(text(data, "send")).getTime() : Date.now();
    if (!Number.isFinite(deadline) || deadline <= Date.now()) return "Escolha um prazo futuro.";
    if (scheduled && (!Number.isFinite(when) || when <= Date.now()))
      return "O envio precisa estar no futuro.";
    if (when >= deadline) return "O envio deve ocorrer antes do prazo.";
    if (!patient) return "Escolha um paciente.";
  };
  return (
    <StepForm
      onClose={close}
      busy={save.busy}
      notice={save.notice}
      submitLabel={scheduled ? "Salvar e agendar" : "Salvar e enviar"}
      steps={[
        {
          title: "Que tipo de atividade?",
          help: "O modelo pode ser reutilizado para outras pessoas.",
          body: (Object.keys(kinds) as ActivityType[]).map((key) => (
            <Choice
              name="type"
              key={key}
              label={kinds[key][0]}
              icon={kinds[key][1]}
              value={key}
              checked={key === type}
              onChange={() => setType(key)}
            />
          )),
        },
        {
          title: "Como se chama a atividade?",
          body: (
            <label>
              Título
              <input
                name="title"
                data-testid="activities-form-title"
                defaultValue={model?.title}
                required
                minLength={3}
                maxLength={180}
              />
            </label>
          ),
          validate: (form) =>
            text(new FormData(form), "title").length < 3
              ? "Use pelo menos 3 caracteres."
              : undefined,
        },
        {
          title: "Qual é o objetivo?",
          body: (
            <label>
              Descrição (opcional)
              <textarea
                name="description"
                defaultValue={model?.description ?? ""}
                maxLength={1000}
              />
            </label>
          ),
        },
        {
          title: "Como realizar a atividade?",
          body: (
            <label>
              Instruções (opcional)
              <textarea
                name="instructions"
                defaultValue={model?.instructions ?? ""}
                maxLength={2000}
              />
            </label>
          ),
        },
        {
          title: "Quer incluir um material?",
          body: (
            <label>
              Link (opcional)
              <input
                type="url"
                name="link"
                placeholder="https://"
                defaultValue={model?.documentUrl ?? ""}
                maxLength={500}
              />
            </label>
          ),
          validate: (form) => {
            const link = text(new FormData(form), "link");
            return link && !/^https?:\/\//i.test(link)
              ? "Use um link que comece com https:// ou http://."
              : undefined;
          },
        },
        {
          title: "Quem vai receber?",
          help: "Confira o nome da pessoa antes de confirmar o envio.",
          body: (
            <>
              {people.length > 4 && (
                <input
                  type="search"
                  aria-label="Buscar paciente"
                  placeholder="Buscar paciente"
                  value={search}
                  onChange={(e) => filter(e.target.value)}
                />
              )}
              {visible.map((person) => (
                <Choice
                  key={person.id}
                  value={person.id}
                  label={person.fullName}
                  name="patient"
                  testId={"activities-form-patient-" + person.id}
                  checked={person.id === patientId}
                  onChange={() => pick(person.id)}
                />
              ))}
              {!visible.length && (
                <p>
                  {people.length
                    ? "Nenhum nome encontrado."
                    : "Cadastre um paciente antes de criar a atividade."}
                </p>
              )}
            </>
          ),
          validate: () =>
            !patient || !visible.some((item) => item.id === patient.id)
              ? "Selecione um paciente."
              : undefined,
        },
        {
          title: "Qual é o prazo?",
          help: "O prazo usa a hora local do aparelho.",
          body: (
            <label>
              Conclusão até
              <input name="due" type="datetime-local" defaultValue={due} required />
            </label>
          ),
          validate: (form) =>
            new Date(text(new FormData(form), "due")).getTime() <= Date.now()
              ? "Escolha um prazo futuro."
              : undefined,
        },
        {
          title: "Quando a atividade se repete?",
          help: "O intervalo determina o próximo prazo após a conclusão. Os dias preferidos ficam registrados no modelo.",
          body: (
            <>
              {(Object.keys(frequencies) as ActivityRecurrenceRule[]).map((key) => (
                <Choice
                  key={key}
                  label={frequencies[key]}
                  name="rule"
                  value={key}
                  checked={rule === key}
                  onChange={() => repeat(key)}
                />
              ))}
              {rule !== "none" && (
                <label>
                  {rule === "daily" ? "Intervalo em dias" : "Intervalo em semanas"}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={30}
                    required
                    name="interval"
                    defaultValue={Number(model?.configuration.recurrence_interval) || 1}
                  />
                </label>
              )}
              {rule === "weekly" && (
                <fieldset className="crdesk-days">
                  <legend>
                    <span>Dias preferidos</span>
                  </legend>
                  {days.map((label, i) => (
                    <label key={label}>
                      <input
                        type="checkbox"
                        name="day"
                        value={i}
                        defaultChecked={Array.isArray(preferred) && preferred.includes(i)}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          ),
        },
        {
          title: "Quando enviar?",
          body: (
            <>
              <Choice
                label="Agora"
                name="mode"
                value="immediate"
                checked={!scheduled}
                onChange={() => schedule(false)}
              />
              <Choice
                label="Agendar"
                name="mode"
                value="scheduled"
                checked={scheduled}
                onChange={() => schedule(true)}
              />
              {scheduled && (
                <label>
                  Enviar em
                  <input type="datetime-local" name="send" required defaultValue={send} />
                </label>
              )}
            </>
          ),
          validate: (form) => validateSend(new FormData(form)),
        },
        {
          title: "Confira a atividade",
          help: "Ao confirmar, você salva o modelo e atribui a atividade ao paciente.",
          validate: (form) => validateSend(new FormData(form)),
          body: (data) => (
            <Review
              rows={[
                ["Paciente", patient?.fullName],
                ["Tipo", kinds[type][0]],
                ["Título", text(data, "title")],
                ["Descrição", text(data, "description")],
                ["Instruções", text(data, "instructions")],
                ["Material", text(data, "link")],
                ["Prazo", dateText(text(data, "due"))],
                ["Envio", scheduled ? dateText(text(data, "send")) : "Agora"],
                [
                  "Repetição",
                  rule === "none"
                    ? "Não repetir"
                    : "A cada " +
                      text(data, "interval") +
                      (rule === "daily" ? " dia(s)" : " semana(s)"),
                ],
                ["Modelo", model ? "Atualizar " + model.title : "Criar novo"],
              ]}
            />
          ),
        },
      ]}
      onSubmit={(event) => {
        const data = new FormData(event.currentTarget);
        const interval = Number(text(data, "interval")) || 1;
        const configuration = {
          ...model?.configuration,
          composer_version: "workspace_v1",
          recurrence_rule: rule,
          recurrence_interval: interval,
          recurrence_weekdays: data.getAll("day").map(Number),
        };
        const template: ActivityTemplateCreatePayload = {
          activityType: type,
          title: text(data, "title"),
          description: text(data, "description") || undefined,
          instructions: text(data, "instructions") || undefined,
          documentUrl: text(data, "link") || undefined,
          configuration,
        };
        const item: Job = {
          id: deliveryId,
          templateId: target.current,
          template,
          stored: false,
          assignment: {
            patientId,
            sendMode: scheduled ? "scheduled" : "immediate",
            scheduledSendAt: scheduled ? new Date(text(data, "send")).toISOString() : undefined,
            dueAt: new Date(text(data, "due")).toISOString(),
            overrides: { ...template, recurrenceRule: rule, recurrenceInterval: interval },
          },
        };
        void save.run(async () => {
          try {
            await deliver(client, token, item);
            done();
          } catch (err) {
            target.current = item.templateId;
            if (
              err instanceof TypeError ||
              (err instanceof ActivityTemplatesApiError && err.statusCode >= 500)
            )
              done(item);
            else throw err;
          }
        }, "");
      }}
    />
  );
}

function Detail({
  id,
  apiClient,
  close,
}: {
  id: string;
  apiClient: ActivitiesApiClient;
  close: () => void;
}) {
  const token = useToken();
  const result = useResource(
    useCallback(() => apiClient.getActivity(token, id), [apiClient, id, token]),
  );
  const item = result.data;
  return (
    <Desk
      title="Detalhes da atividade"
      help="Acompanhe o andamento da atividade e o retorno do paciente."
    >
      <div>
        <button onClick={close}>
          <Icon name="arrow-back-outline" />
          Voltar às atividades
        </button>
      </div>
      {result.error && <Failure message={result.error} again={result.retry} />}
      {!result.error && !item && <p role="status">Abrindo atividade…</p>}
      {item && (
        <>
          <div>
            <h2>{item.title}</h2>
            <p>
              {item.patientName} · {states[item.status]}
            </p>
          </div>
          <Review
            rows={[
              ["Prazo", dateText(item.dueAt)],
              ["Tipo", kinds[item.activityType][0]],
              ["Objetivo", item.description],
              ["Instruções", item.instructions],
              ["Material", item.documentUrl],
              ["Retorno", item.feedbackNote],
            ]}
          />
        </>
      )}
    </Desk>
  );
}

export function PsychologistActivitiesScreen({
  apiClient = activitiesApi,
  templatesClient = templatesApi,
  patientsClient = patientsApi,
}: {
  apiClient?: ActivitiesApiClient;
  templatesClient?: ActivityTemplatesApiClient;
  patientsClient?: PatientsApiClient;
}) {
  const token = useToken();
  const owner = useAuthStore((s) => s.profile?.userId);
  const [selected, select] = useState<string>();
  const [editor, edit] = useState<ActivityTemplateListItem | null>();
  const [tab, choose] = useState(0);
  const [query, search] = useState("");
  const [message, notify] = useState("");
  const [queue, setQueue] = useState<Job[]>([]);
  const reload = useResource(
    useCallback(async () => {
      const [models, items, people] = await Promise.all([
        templatesClient.listTemplates(token, { limit: 200, includeArchived: false }),
        apiClient.listActivities(token, { limit: 200 }),
        patientsClient.list(token),
      ]);
      return { models, items, people };
    }, [apiClient, templatesClient, patientsClient, token]),
    true,
    "activities",
  );
  const sync = useSubmit();
  useEffect(() => {
    if (!owner) return;
    const target = takeOfficeTarget(owner, "activity");
    if (target) select(target);
    let obsolete = false;
    void sessionDrafts.getItem(queueKey + owner).then((raw) => {
      if (!obsolete && raw) setQueue(JSON.parse(raw));
    });
    return () => {
      obsolete = true;
    };
  }, [owner]);
  const store = useCallback(
    (list: Job[]) => {
      setQueue(list);
      if (owner) void sessionDrafts.setItem(queueKey + owner, JSON.stringify(list));
    },
    [owner],
  );
  const retry = () => {
    void sync.run(async () => {
      for (const [index, job] of queue.entries()) {
        try {
          await deliver(templatesClient, token, job);
        } catch (err) {
          store(queue.slice(index));
          throw err;
        }
      }
      store([]);
      reload.retry();
      notify("Envios sincronizados.");
    }, "");
  };
  useEffect(() => {
    if (!queue.length) return;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  });
  if (selected)
    return <Detail apiClient={apiClient} id={selected} close={() => select(undefined)} />;
  const items = reload.data?.items ?? [];
  const people = reload.data?.people ?? [];
  const models = reload.data?.models ?? [];
  if (editor !== undefined)
    return (
      <Builder
        model={editor}
        people={people}
        client={templatesClient}
        close={() => edit(undefined)}
        done={(job) => {
          if (job) store([...queue, job]);
          edit(undefined);
          choose(0);
          search("");
          notify(job ? "Aguardando conexão nesta sessão." : "Atividade salva e atribuída.");
          reload.retry();
        }}
      />
    );
  const active = items.filter((item) => item.status !== "completed" && item.status !== "canceled");
  const ended = items.filter((item) => item.status === "completed" || item.status === "canceled");
  const filtered = (tab === 0 ? active : ended).filter((item) =>
    matches(item.title + " " + item.patientName, query),
  );
  const library = models.filter((model) => matches(model.title, query));
  const empty = tab === 2 ? !library.length : !filtered.length;
  const create = () => {
    sync.reset();
    notify("");
    edit(null);
  };
  return (
    <Desk
      title="Atividades"
      refresh={reload.retry}
      help="Veja o que está em andamento, consulte atividades encerradas ou use um modelo para uma nova atribuição."
      action={
        <button
          className="co-primary"
          data-testid="activities-create-card"
          disabled={!reload.data || sync.busy}
          onClick={create}
        >
          <Icon name="add-outline" />
          Criar atividade
        </button>
      }
    >
      {reload.error && <Failure message={reload.error} again={reload.retry} />}
      {message && <p role="status">{message}</p>}
      {sync.notice}
      {!!queue.length && (
        <div className="crdesk-actions">
          <strong>{queue.length} na fila desta sessão</strong>
          <button disabled={sync.busy} onClick={retry}>
            <Icon name="sync-outline" />
            Sincronizar agora
          </button>
        </div>
      )}
      {!reload.data && !reload.error && <p role="status">Carregando atividades…</p>}
      {reload.data && (
        <>
          <div className="crdesk-tabs">
            {tabs.map((name, i) => (
              <button
                key={name}
                aria-pressed={tab === i}
                onClick={() => {
                  choose(i);
                  search("");
                }}
              >
                {name}
                <span>{[active, ended, models][i].length}</span>
              </button>
            ))}
          </div>
          {([active, ended, models][tab].length > 0 || query) && (
            <Search
              label={tab === 2 ? "Buscar modelo" : "Buscar atividade ou paciente"}
              query={query}
              change={search}
            />
          )}
          {empty ? (
            <Empty
              icon={tab === 2 ? "albums-outline" : "leaf-outline"}
              title={
                query
                  ? "Nenhum resultado"
                  : tab === 2
                    ? "Sua biblioteca de modelos"
                    : tab === 1
                      ? "Nenhuma atividade encerrada"
                      : "Sem atividades em curso"
              }
              description={
                query
                  ? "Confira o nome ou tente outra busca."
                  : !people.length
                    ? "Cadastre um paciente para começar."
                    : tab === 2
                      ? "Cada nova atividade cria um modelo que você pode reutilizar."
                      : tab === 1
                        ? "Atividades concluídas ou canceladas ficam aqui."
                        : "Crie uma atividade ou escolha um modelo para acompanhar o progresso."
              }
              action={
                query ? (
                  <button onClick={() => search("")}>Limpar busca</button>
                ) : !people.length ? (
                  <Go path="/psicologo/pacientes">Ver pacientes</Go>
                ) : tab === 0 && models.length ? (
                  <button onClick={() => choose(2)}>Escolher modelo</button>
                ) : null
              }
            />
          ) : (
            <div className="crdesk-list">
              {tab === 2
                ? library.map((item) => (
                    <Entry
                      key={item.id}
                      icon={kinds[item.activityType][1]}
                      title={item.title}
                      subtitle={kinds[item.activityType][0] + " · " + dateText(item.updatedAt)}
                      state="Usar modelo"
                      id={"activity-item-" + item.id}
                      onOpen={() => edit(item)}
                    />
                  ))
                : filtered.map((item) => (
                    <Entry
                      key={item.id}
                      icon={kinds[item.activityType][1]}
                      title={item.title}
                      subtitle={item.patientName + " · " + dateText(item.dueAt)}
                      state={states[item.status]}
                      attention={item.status === "overdue"}
                      onOpen={() => select(item.id)}
                    />
                  ))}
            </div>
          )}
        </>
      )}
    </Desk>
  );
}
