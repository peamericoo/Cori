import { ScreenAction } from "../../../features/office/ActionDock.web";
import { Landscape } from "../../../features/office/Landscape.web";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { PsychologistPatientsScreen } from "../../../features/patients/screens/PsychologistPatientsScreen";
import { createPatientsApiClient } from "../../../features/patients/api/patientsApiClient";
import type {
  PatientListItem,
  PatientContactChannel,
  PatientUpdatePayload,
} from "../../../features/patients/api/types";
import {
  Icon,
  Dialog,
  Failure,
  Go,
  useResource,
  useToken,
  useSubmit,
} from "../../../features/office/ui.web";

import { Presence } from "../../../features/office/Motion.web";
import { Timeline } from "../../../features/office/Timeline.web";
import { localTime, dateLabel } from "../../../features/office/dates";
import { officeApi } from "../../../features/office/admin";
import { Review, StepForm } from "../../../features/office/Flow.web";
import "../../../features/office/officeFields.css";
import "../../../features/patients/directory.css";

const api = createPatientsApiClient();
const channels = { email: "E-mail", phone: "Telefone", whatsapp: "WhatsApp" };
function Contact({ id, close, done }: { id: string; close: () => void; done: () => void }) {
  const token = useToken();
  const { data, error, retry } = useResource(
    useCallback(() => (id === "new" ? Promise.resolve(null) : api.get(token, id)), [id, token]),
    false,
  );
  const { busy, run, notice } = useSubmit();
  if (data === undefined)
    return (
      <section>
        {error ? <Failure message={error} again={retry} /> : <p role="status">Buscando contato…</p>}
        <button onClick={close}>Voltar</button>
      </section>
    );
  return (
    <StepForm
      onClose={close}
      busy={busy}
      notice={notice}
      submitLabel="Salvar contato"
      steps={[
        {
          title: "Qual é o nome completo?",
          help: "Use o nome que identifica a pessoa na agenda e no financeiro. O nome de preferência vem a seguir.",
          body: (
            <div className="co-input-stack">
              <input
                aria-label="Nome completo"
                autoComplete="off"
                name="name"
                required
                minLength={3}
                maxLength={180}
                defaultValue={data?.fullName}
              />
            </div>
          ),
          validate: (form) =>
            String(new FormData(form).get("name")).trim().length < 3
              ? "O nome precisa ter pelo menos três caracteres."
              : undefined,
        },
        {
          title: "Como prefere ser chamado?",
          help: "O nome de preferência é opcional. Se ficar em branco, o portal usa o nome completo.",
          body: (
            <input
              aria-label="Nome de preferência"
              name="preferred"
              placeholder="Opcional"
              autoComplete="off"
              maxLength={120}
              defaultValue={data?.preferredName ?? ""}
            />
          ),
        },
        {
          title: "Qual é o e-mail do paciente?",
          help: "Só informe o e-mail se a pessoa tiver concordado em compartilhá-lo. É possível cadastrar sem e-mail.",
          body: (
            <input
              aria-label="E-mail"
              name="email"
              type="email"
              placeholder="Opcional"
              autoComplete="off"
              autoCapitalize="none"
              maxLength={255}
              defaultValue={data?.email ?? ""}
            />
          ),
        },
        {
          title: "Qual é o telefone?",
          help: "Inclua o DDD. Aceito entre 8 e 15 dígitos, com ou sem o código do país.",
          body: (
            <input
              aria-label="Telefone"
              name="phone"
              type="tel"
              placeholder="Opcional"
              autoComplete="off"
              maxLength={40}
              defaultValue={data?.phone ?? ""}
            />
          ),
          validate: (form) => {
            const number = String(new FormData(form).get("phone")).trim();
            return number &&
              (!/^[+() .0-9-]+$/.test(number) || !/^\d{8,15}$/.test(number.replace(/\D/g, "")))
              ? "Confira o telefone e use entre 8 e 15 dígitos."
              : undefined;
          },
        },
        {
          title: "Qual é o canal preferido?",
          help: "Este registro serve para consultar a preferência de contato. Salvar não envia mensagens.",
          body: (
            <div className="co-options" role="radiogroup" aria-label="Canal preferido">
              {Object.entries(channels).map(([value, label]) => (
                <label key={value}>
                  <Icon
                    name={
                      value === "phone"
                        ? "call-outline"
                        : value === "email"
                          ? "mail-outline"
                          : "logo-whatsapp"
                    }
                  />
                  {label}
                  <input
                    required
                    type="radio"
                    name="channel"
                    value={value}
                    defaultChecked={(data?.preferredContactChannel ?? "phone") === value}
                  />
                </label>
              ))}
            </div>
          ),
        },
        {
          title: "Confira o contato",
          help: "O cadastro organiza os dados de contato. A ativação do acesso é feita separadamente.",
          body: (values: FormData) => {
            const email = String(values.get("email")).trim().toLowerCase();
            const phone = String(values.get("phone")).trim();
            const channel = values.get("channel") as PatientContactChannel;
            return (
              <div className="co-input-stack">
                <Review
                  rows={[
                    ["Nome", String(values.get("name")).trim()],
                    ["Preferência", String(values.get("preferred")).trim() || "Nome completo"],
                    ["E-mail", email || "Sem e-mail"],
                    ["Telefone", phone || "Sem telefone"],
                    ["Canal", channels[channel]],
                  ]}
                />
                {data && email !== (data.email ?? "").toLowerCase() && (
                  <p className="co-warning">
                    Mudar o e-mail invalida os códigos de ativação pendentes.
                  </p>
                )}
                <p>Salvar o contato não envia convites.</p>
              </div>
            );
          },
        },
      ]}
      onSubmit={(e, dismiss) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const text = (name: string) => values.get(name)?.toString().trim() || undefined;
        const payload: PatientUpdatePayload = {
          fullName: text("name") ?? "",
          preferredName: text("preferred"),
          phone: text("phone"),
          email: text("email"),
          preferredContactChannel: text("channel") as PatientContactChannel,
          birthDate: data?.birthDate ?? undefined,
          pronouns: data?.pronouns ?? undefined,
          emergencyContactName: data?.emergencyContactName ?? undefined,
          emergencyContactPhone: data?.emergencyContactPhone ?? undefined,
          communicationNotes: data?.communicationNotes ?? undefined,
        };
        void run(async () => {
          if (data) await api.update(token, id, payload);
          else await api.create(token, payload);
          dismiss(done);
        });
      }}
    />
  );
}

export default function Patients() {
  const { modo } = useLocalSearchParams();
  return modo === "original" ? <PsychologistPatientsScreen /> : <Directory />;
}
const pageSize = 24;
type Panel = "actions" | "contact" | "history";
type Open = { id: string; panel: Panel };
type Task = { kind: "edit"; id: string } | { kind: "archive"; person: PatientListItem };

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}
function initials(fullName: string) {
  if (!fullName.trim()) return "?";
  const words = fullName.trim().split(/\s+/);
  return (
    Array.from(words[0])[0] + (words.length > 1 ? Array.from(words[words.length - 1])[0] : "")
  ).toLocaleUpperCase("pt-BR");
}
function maskedContact(person: PatientListItem) {
  if (person.preferredContactChannel === "email")
    return person.email ? person.email.slice(0, 1) + "•••@•••" : "Sem e-mail";
  const phone = person.phone?.replace(/\D/g, "");
  return phone ? "•••• " + phone.slice(-4) : "Sem telefone";
}

function Archive({
  person,
  close,
  done,
}: {
  person: PatientListItem;
  close: () => void;
  done: () => void;
}) {
  const token = useToken();
  const { busy, run, notice } = useSubmit();
  return (
    <StepForm
      onClose={close}
      busy={busy}
      notice={notice}
      submitLabel="Sim, arquivar"
      steps={[
        {
          title: "Arquivar este cadastro?",
          body: (
            <div className="co-input-stack">
              <Review
                rows={[
                  ["Paciente", person.fullName],
                  [channels[person.preferredContactChannel], maskedContact(person)],
                ]}
              />
              <p className="co-warning">
                O cadastro sairá da lista e a pessoa perderá o acesso ao portal. O histórico será
                preservado.
              </p>
            </div>
          ),
          help: "Feche esta tela para manter o cadastro ativo.",
        },
      ]}
      onSubmit={(e, dismiss) => {
        e.preventDefault();
        void run(async () => {
          await api.archive(token, person.id);
          dismiss(done);
        });
      }}
    />
  );
}

function Card({
  person,
  panel,
  show,
  start,
  tz,
}: {
  person: PatientListItem;
  panel?: Panel;
  show: (panel?: Panel) => void;
  start: (task: Task) => void;
  tz?: string;
}) {
  const id = useId();
  const menu = useRef<HTMLButtonElement>(null);
  const contact = useRef<HTMLButtonElement>(null);
  const preferred = person.preferredContactChannel;
  const nickname = person.preferredName?.trim();
  const edit = () => start({ kind: "edit", id: person.id });
  const history = panel === "history";
  const revealed = panel === "contact";
  const actions = panel === "actions" || history;
  const visit = person.nextSession;
  const next = visit && tz && localTime(visit.scheduledStartAt, tz);
  function close() {
    show();
    (revealed ? contact : menu).current?.focus({ preventScroll: true });
  }

  return (
    <article
      aria-labelledby={id}
      className="pd-card"
      data-open={!!panel}
      onKeyDown={(e) => {
        if (panel && !history && e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
    >
      <div className="pd-person">
        <button
          className="pd-toggle"
          ref={menu}
          aria-label={"Ações de " + person.fullName}
          aria-expanded={actions}
          aria-controls={id + "-actions"}
          onClick={() => (actions ? close() : show("actions"))}
        >
          <span aria-hidden="true" className="pd-avatar">
            {initials(person.fullName)}
          </span>
          <span className="pd-identity">
            <strong id={id}>{person.fullName}</strong>
            {nickname && nickname !== person.fullName && <span>Prefere {nickname}</span>}
          </span>
          <span className="pd-next">
            {next && visit ? (
              <>
                <Icon name="calendar-outline" size={15} />
                <span className="co-sr">Próxima consulta</span>
                <time dateTime={visit.scheduledStartAt}>
                  {dateLabel(next.slice(0, 10), { day: "numeric", month: "short" })} ·{" "}
                  {next.slice(11)}
                </time>
                {visit.patientResponse === "declined" && (
                  <span className="vs-declined">Paciente recusou</span>
                )}
              </>
            ) : (
              <span>{visit ? "Consulta agendada" : "Sem consulta marcada"}</span>
            )}
          </span>
          <Icon name="chevron-down-outline" size={18} />
        </button>
        <button
          className="pd-contact"
          ref={contact}
          aria-expanded={revealed}
          aria-controls={id + "-contact"}
          aria-label={(revealed ? "Ocultar contato de " : "Ver contato de ") + person.fullName}
          onClick={() => (revealed ? close() : show("contact"))}
        >
          <Icon
            name={
              preferred === "email"
                ? "mail-outline"
                : preferred === "whatsapp"
                  ? "logo-whatsapp"
                  : "call-outline"
            }
            size={18}
          />
          <span>{channels[preferred]}</span>
          <span>{maskedContact(person)}</span>
          <Icon name={revealed ? "eye-off-outline" : "eye-outline"} size={19} />
        </button>
      </div>
      <div id={id + "-actions"}>
        <Presence show={actions} mode="expand">
          {actions && (
            <div className="pd-menu" role="group" aria-label="Ações do cadastro">
              <button onClick={() => show("history")} aria-haspopup="dialog">
                <Icon name="time-outline" /> Histórico do paciente
              </button>
              <button onClick={edit} aria-label={"Editar contato de " + person.fullName}>
                <Icon name="pencil-outline" /> Editar contato
              </button>
              <button className="danger" onClick={() => start({ kind: "archive", person })}>
                <Icon name="archive-outline" /> Arquivar contato
              </button>
            </div>
          )}
        </Presence>
      </div>
      <div id={id + "-contact"}>
        <Presence show={revealed} mode="expand">
          {revealed && (
            <div className="pd-reveal">
              <dl>
                <div>
                  <dt>Telefone</dt>
                  <dd>{person.phone || "Não informado"}</dd>
                </div>
                <div>
                  <dt>E-mail</dt>
                  <dd>{person.email || "Não informado"}</dd>
                </div>
                <div>
                  <dt>Origem</dt>
                  <dd>{person.profileSource === "intake" ? "Triagem" : "Cadastro manual"}</dd>
                </div>
              </dl>
              <button onClick={edit} aria-label={"Editar contato de " + person.fullName}>
                <Icon name="pencil-outline" /> Editar contato
              </button>
            </div>
          )}
        </Presence>
      </div>
      <Presence show={history} mode="panel">
        {history && (
          <Dialog title="Histórico do paciente" close={() => show("actions")}>
            <div className="pd-timeline">
              <strong>{person.fullName}</strong>
              {tz ? (
                <Timeline scope={{ patientId: person.id }} tz={tz} />
              ) : (
                <p role="status">Buscando fuso do consultório…</p>
              )}
            </div>
          </Dialog>
        )}
      </Presence>
    </article>
  );
}

function Directory() {
  const token = useToken();
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState<PatientContactChannel | "">("");
  const [order, sort] = useState("name");
  const [limit, setLimit] = useState(pageSize);
  const [open, setOpen] = useState<Open>();
  const [task, setTask] = useState<Task>();
  const [saved, setSaved] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  // The list API already returns all active records. Filter in memory to avoid
  // placing free-text names, numbers or emails in URLs and server access logs.
  const { data, error, retry } = useResource(
    useCallback(() => api.list(token), [token]),
    true,
    "directory",
  );
  const zone = useResource(
    useCallback(async () => (await officeApi(token).availability()).timezone, [token]),
    false,
  );
  const results = useMemo(() => {
    const query = normalize(search);
    const phone = /^[\d+().\s-]+$/.test(query) ? query.replace(/\D/g, "") : "";
    const visible = (data ?? []).filter((p) => {
      if (channel && p.preferredContactChannel !== channel) return false;
      if (!query) return true;
      return (
        [p.fullName, p.preferredName, p.email, p.phone].some(
          (value) => value && normalize(value).includes(query),
        ) || !!(phone && p.phone?.replace(/\D/g, "").includes(phone))
      );
    });
    if (order === "name") {
      const names = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });
      visible.sort((a, b) => names.compare(a.fullName, b.fullName));
    } else if (order === "next") {
      visible.sort(
        (a, b) =>
          (a.nextSession ? Date.parse(a.nextSession.scheduledStartAt) : Infinity) -
          (b.nextSession ? Date.parse(b.nextSession.scheduledStartAt) : Infinity),
      );
    } else visible.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return visible;
  }, [data, search, channel, order]);

  function reset() {
    setOpen(undefined);
    setSaved("");
    setLimit(pageSize);
  }
  function clear() {
    reset();
    setChannel("");
    setSearch("");
    field.current?.focus();
  }
  function start(next: Task) {
    const active = document.activeElement;
    origin.current =
      active?.closest(".pd-card")?.querySelector<HTMLButtonElement>(".pd-toggle") ??
      (active instanceof HTMLElement ? active : null);
    setOpen(undefined);
    setSaved("");
    setTask(next);
  }
  function close() {
    setTask(undefined);
    requestAnimationFrame(() => {
      const target = origin.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
      else field.current?.closest("main")?.focus();
    });
  }
  function done() {
    if (task?.kind === "edit" && task.id === "new") clear();
    setOpen(undefined);
    setSaved(task?.kind === "archive" ? "Cadastro arquivado." : "Contatos atualizados.");
    setTask(undefined);
    retry();
    requestAnimationFrame(() => {
      const main = field.current?.closest("main");
      main?.scrollTo(0, 0);
      main?.focus();
    });
  }
  const create = () => start({ kind: "edit", id: "new" });
  useEffect(() => {
    if (!open || task) return;
    function away(e: Event) {
      if (e.target instanceof Element && !e.target.closest(".pd-card[data-open=true]"))
        setOpen(undefined);
    }
    function hide() {
      if (document.hidden) setOpen(undefined);
    }
    document.addEventListener("click", away, true);
    document.addEventListener("focusin", away);
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("click", away, true);
      document.removeEventListener("focusin", away);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [open, task]);
  const filtered = !!search.trim() || !!channel;
  return (
    <section className="pd-directory">
      <header className="co-vista">
        <Landscape scene="directory" />
        <h1>Pacientes</h1>
      </header>
      <ScreenAction>
        <button className="co-primary" onClick={create} aria-label="Novo paciente">
          <Icon name="person-add-outline" size={18} />
          Novo paciente
        </button>
      </ScreenAction>
      <div role="search" className="pd-search">
        <div>
          <Icon name="search-outline" size={21} />
          <input
            ref={field}
            type="search"
            aria-label="Buscar contatos"
            placeholder="Nome, e-mail ou telefone"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={search}
            onChange={(e) => {
              reset();
              setSearch(e.target.value);
            }}
          />
          {!!search && (
            <button
              aria-label="Limpar busca"
              onClick={() => {
                reset();
                setSearch("");
                field.current?.focus();
              }}
            >
              <Icon name="close-circle" size={19} />
            </button>
          )}
        </div>
        <label className="pd-filter" data-active={!!channel}>
          <Icon name="options-outline" size={23} />
          <select
            aria-label="Filtrar canal"
            value={channel}
            onChange={(e) => {
              reset();
              setChannel(e.target.value as typeof channel);
            }}
          >
            <option value="">Todos os canais</option>
            {Object.entries(channels).map(([v, k]) => (
              <option value={v} key={v}>
                {k}
              </option>
            ))}
          </select>
        </label>
      </div>
      {channel && (
        <button
          className="pd-chip"
          onClick={() => {
            reset();
            setChannel("");
          }}
          aria-label={"Remover filtro " + channels[channel]}
        >
          {channels[channel]} <Icon name="close" size={16} />
        </button>
      )}
      {error && <Failure message={error} again={retry} />}
      {zone.error && <Failure message={zone.error} again={zone.retry} />}
      {saved && (
        <p className="co-success" role="status">
          <Icon name="checkmark-circle-outline" />
          {saved}
        </p>
      )}
      {data ? (
        <>
          <div className="pd-tools">
            <span role="status">
              {results.length === 1 ? "1 paciente ativo" : results.length + " pacientes ativos"}
            </span>
            <label className="pd-sort">
              <Icon name="swap-vertical-outline" size={16} />
              {order === "name" ? "Nome A–Z" : order === "next" ? "Próxima consulta" : "Recentes"}
              <Icon name="chevron-down" size={14} />
              <select
                aria-label="Ordenar pacientes"
                value={order}
                onChange={(e) => {
                  reset();
                  sort(e.target.value);
                }}
              >
                <option value="name">Nome A–Z</option>
                <option value="next">Próxima consulta</option>
                <option value="updated">Atualizados recentemente</option>
              </select>
            </label>
          </div>
          {!results.length ? (
            <div className="pd-empty">
              <img src={filtered ? "/guide/cori4.png" : "/guide/cori0.png"} alt="" />
              <strong>{filtered ? "Nenhum contato encontrado." : "Sua lista começa aqui."}</strong>
              <p>
                {filtered
                  ? "Confira a busca ou remova os filtros."
                  : "Cadastre o primeiro paciente para organizar os atendimentos."}
              </p>
              <button onClick={filtered ? clear : create}>
                <Icon name={filtered ? "refresh-outline" : "person-add-outline"} />
                {filtered ? "Limpar filtros" : "Cadastrar paciente"}
              </button>
            </div>
          ) : (
            <div className="pd-grid">
              {results.slice(0, limit).map((person) => (
                <Card
                  key={person.id}
                  person={person}
                  tz={zone.data}
                  start={start}
                  panel={open?.id === person.id ? open.panel : undefined}
                  show={(panel) => setOpen(panel ? { id: person.id, panel } : undefined)}
                />
              ))}
            </div>
          )}
          {results.length > limit && (
            <button className="pd-more" onClick={() => setLimit(limit + pageSize)}>
              Mostrar mais <Icon name="chevron-down-outline" />
            </button>
          )}
        </>
      ) : (
        !error && (
          <p role="status" className="pd-empty">
            Buscando pacientes…
          </p>
        )
      )}
      <footer>
        <Go path="/psicologo/pacientes?modo=original">
          Histórico e detalhes dos pacientes
          <Icon name="arrow-forward" />
        </Go>
      </footer>
      {task?.kind === "edit" && <Contact key={task.id} id={task.id} close={close} done={done} />}
      {task?.kind === "archive" && <Archive person={task.person} close={close} done={done} />}
    </section>
  );
}
