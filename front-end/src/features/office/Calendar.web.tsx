import { ScreenAction } from "./ActionDock.web";
import "./calendar.css";
import { Landscape } from "../office/Landscape.web";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { useFocusEffect } from "expo-router";
import { takeOfficeTarget } from "../../shared/officeTarget";
import { authStore } from "../auth/store/authStore";
import { createSessionsApiClient } from "../sessions/api/sessionsApiClient";
import type {
  SessionAgendaItem,
  SessionActionPayload,
  SessionLocationMode,
} from "../sessions/api/types";
import type { PatientListItem } from "../patients/api/types";
import { createPatientsApiClient } from "../patients/api/patientsApiClient";
import { useAuthStore } from "../auth/hooks/useAuthStore";
import { officeApi } from "./admin";
import {
  dateLabel,
  localTime,
  monthCells,
  move,
  toInstant,
  weekCells,
  yearMonths,
  calendarMemory,
  agendaPeriod,
  type CalendarView,
} from "./dates";
import { Icon, Dialog, Go, useResource, useSubmit, useToken, Failure } from "./ui.web";

import { Review, StepForm } from "./Flow.web";
import { Modality, modalities as modes, when, zoneName } from "./OfficeFields.web";

import { Indicators } from "./Indicators.web";
import { active, captions, applyVisit, appointmentsByStatus, type Segment } from "./appointments";
import { Visit } from "./Visit.web";
import { Presence, MotionLayout } from "./Motion.web";
import { useResults } from "./Cascade.web";

const sessions = createSessionsApiClient();
const patients = createPatientsApiClient();
const days = ["S", "T", "Q", "Q", "S", "S", "D"];
const viewLabels = { day: "Dia", week: "Semana", month: "Mês", year: "Ano" };
type Snapshot = {
  privateNames?: boolean;
  policy?: { timezone: string; slot_minutes: number };
  calendar?: { period: string; rows: SessionAgendaItem[] };
  overview?: { period: string; rows: SessionAgendaItem[] };
  selection?: { day: string; view: CalendarView; timezone: string };
};
const getSnapshot = calendarMemory(authStore, (): Snapshot => ({}));

function PatientPicker({ contacts }: { contacts: PatientListItem[] }) {
  const [query, setQuery] = useState("");
  const normalize = (value: string) =>
    value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
  const terms = normalize(query.trim());
  const people = terms
    ? contacts.filter((p) => normalize(p.fullName + " " + (p.preferredName ?? "")).includes(terms))
    : contacts;
  return (
    <div className="co-input-stack">
      {contacts.length > 5 && (
        <input
          type="search"
          aria-label="Buscar por nome"
          placeholder="Buscar por nome"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {!people.length && <p role="status">Nenhum nome encontrado. Confira a busca.</p>}
      <div className="co-options co-pick" role="radiogroup" aria-label="Paciente">
        {people.map((p) => {
          const names = p.fullName.trim().split(/\s+/);
          const subtitle =
            p.preferredName && p.preferredName !== p.fullName
              ? p.preferredName
              : p.phone
                ? "Telefone final " + p.phone.slice(-4)
                : "";
          return (
            <label key={p.id}>
              <span aria-hidden="true" className="co-initials">
                {(
                  names[0].slice(0, 1) +
                  (names.length > 1 ? names[names.length - 1].slice(0, 1) : "")
                ).toLocaleUpperCase("pt-BR")}
              </span>
              <span>
                {p.fullName}
                {subtitle && <span className="muted">{subtitle}</span>}
              </span>
              <input type="radio" name="patient" value={p.id} required />
            </label>
          );
        })}
      </div>
    </div>
  );
}

function NewVisit({
  day,
  tz,
  close,
  done,
  duration,
}: {
  day: string;
  tz: string;
  duration: number;
  close: () => void;
  done: () => void;
}) {
  const token = useToken();
  const contacts = useResource(
    useCallback(() => patients.list(token), [token]),
    false,
  );
  const previousSeries = useRef<{ request: string; key: string } | null>(null);
  const { run, busy, notice } = useSubmit();
  const initialStart = day + "T09:00";
  const initialEnd = localTime(
    new Date(Date.parse(toInstant(initialStart, tz)) + duration * 60000),
    tz,
  );
  const steps: ComponentProps<typeof StepForm>["steps"] = [];
  steps.push({
    title: "Selecione seu paciente",
    help: "Escolha um contato ativo. Se a pessoa ainda não está na lista, faça o cadastro em Pacientes.",
    body: (
      <div className="co-input-stack">
        {contacts.error && <Failure message={contacts.error} again={contacts.retry} />}
        {!contacts.data && !contacts.error && <p role="status">Buscando pacientes…</p>}
        {contacts.data?.length === 0 ? (
          <Go path="/psicologo/pacientes">Cadastrar o primeiro paciente</Go>
        ) : (
          <PatientPicker contacts={contacts.data ?? []} />
        )}
      </div>
    ),
    validate: (form) =>
      !new FormData(form).get("patient") ? "Escolha um paciente para continuar." : undefined,
  });
  const checkTime = (form: HTMLFormElement, end = false) => {
    const values = new FormData(form);
    try {
      const start = toInstant(String(values.get("start")), tz);
      if (end && toInstant(String(values.get("end")), tz) <= start)
        return "O término precisa ser posterior ao início.";
    } catch {
      return "Confira a data e o horário. Evite a mudança de fuso.";
    }
  };
  steps.push(
    {
      title: "Quando começa a consulta?",
      help: "Use o horário do consultório, mesmo que seu aparelho esteja em outro fuso.",
      body: (
        <div className="co-input-stack">
          <input
            aria-label="Início"
            type="datetime-local"
            name="start"
            required
            defaultValue={initialStart}
            onChange={(e) => {
              const form = e.currentTarget.form!;
              try {
                const iso = toInstant(e.currentTarget.value, tz);
                (form.elements.namedItem("end") as HTMLInputElement).value = localTime(
                  new Date(Date.parse(iso) + duration * 60000),
                  tz,
                );
              } catch {
                // Native date inputs can emit an incomplete local time.
              }
            }}
          />
          <p>Horário de {zoneName(tz)}</p>
        </div>
      ),
      validate: (form) => checkTime(form),
    },
    {
      title: "Quando termina?",
      help: "Ao mudar o início, sugiro o término com base na duração habitual do consultório. Você pode ajustá-lo aqui.",
      body: (
        <input
          aria-label="Término"
          type="datetime-local"
          name="end"
          required
          defaultValue={initialEnd}
        />
      ),
      validate: (form) => checkTime(form, true),
    },
  );
  steps.push(
    {
      title: "Como será o atendimento?",
      help: "A modalidade aparece nos detalhes da consulta para o paciente.",
      body: <Modality />,
    },
    {
      title: "A consulta se repete?",
      help: "A série mantém o mesmo dia da semana e horário. Se houver conflito, nenhuma das consultas será criada.",
      body: (
        <select aria-label="Repetição" name="count" defaultValue="1">
          <option value="1">Somente esta consulta</option>
          {Array.from({ length: 11 }, (_, i) => (
            <option key={i} value={i + 2}>
              {i + 2} consultas semanais
            </option>
          ))}
        </select>
      ),
    },
  );
  steps.push({
    title: "Confira a consulta",
    help: "Confira o nome, a data e o horário antes de salvar. A agenda do paciente acompanha as alterações.",
    body: (values: FormData) => {
      const name = contacts.data?.find((p) => p.id === values.get("patient"))?.fullName;
      const rows: [string, ReactNode][] = [["Paciente", name]];
      const start = String(values.get("start"));
      const end = String(values.get("end"));
      rows.push(["Início", when(start)], ["Término", when(end)]);
      const count = Number(values.get("count"));
      if (count > 1)
        rows.push(
          ["Série", count + " consultas semanais, incluindo a primeira"],
          ["Última consulta", when(move(start.slice(0, 10), 7 * (count - 1)) + start.slice(10))],
        );
      rows.push(
        ["Fuso", zoneName(tz)],
        ["Modalidade", modes[values.get("mode") as SessionLocationMode]],
      );
      return <Review rows={rows} />;
    },
  });
  return (
    <StepForm
      steps={steps}
      busy={busy}
      notice={notice}
      submitLabel="Agendar"
      onClose={close}
      onSubmit={(e, dismiss) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        void run(async () => {
          const single = {
            patientId: String(fields.get("patient")),
            scheduledStartAt: toInstant(String(fields.get("start")), tz),
            scheduledEndAt: toInstant(String(fields.get("end")), tz),
            locationMode: fields.get("mode") as SessionLocationMode,
          };
          const count = Number(fields.get("count"));
          if (count === 1) await sessions.createSession(token, single);
          else {
            const series = {
              patient_id: single.patientId,
              scheduled_start_at: single.scheduledStartAt,
              scheduled_end_at: single.scheduledEndAt,
              location_mode: single.locationMode,
              count,
            };
            const request = JSON.stringify(series);
            if (previousSeries.current?.request !== request)
              previousSeries.current = { request, key: crypto.randomUUID() };
            await officeApi(token).series(series, previousSeries.current.key);
          }
          dismiss(done);
        });
      }}
    />
  );
}
function CalendarGrid({
  day,
  select,
  sessions,
  tz,
  compact,
}: {
  day: string;
  select: (key: string) => void;
  sessions: SessionAgendaItem[];
  tz: string;
  compact?: "week" | "month";
}) {
  const marked = new Set(
    sessions.filter(active).map((item) => localTime(item.scheduledStartAt, tz).slice(0, 10)),
  );
  const today = localTime(new Date(), tz).slice(0, 10);
  const cells = compact === "week" ? weekCells(day) : monthCells(day);
  return (
    <section className={compact ? "co-inline-calendar" : "co-month"}>
      {!compact && (
        <header>
          <strong className="co-appointments-date">
            {dateLabel(day, { month: "long", year: "numeric" })}
          </strong>
          <div>
            <button
              className="co-quiet"
              aria-label="Mês anterior"
              onClick={() => select(move(day, -1, "month"))}
            >
              <Icon name="chevron-back" />
            </button>
            <button
              className="co-quiet"
              aria-label="Próximo mês"
              onClick={() => select(move(day, 1, "month"))}
            >
              <Icon name="chevron-forward" />
            </button>
          </div>
        </header>
      )}
      <div className="co-grid">
        {days.map((name, i) => (
          <span key={i} aria-hidden="true">
            {name}
          </span>
        ))}
        {cells.map((key) => (
          <button
            key={key}
            className={
              (compact !== "week" && key.slice(0, 7) !== day.slice(0, 7) ? "adjacent " : "") +
              (marked.has(key) ? "scheduled" : "")
            }
            aria-label={
              dateLabel(key, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) +
              (marked.has(key) ? ", com consulta" : "")
            }
            aria-current={key === today ? "date" : undefined}
            aria-pressed={key === day}
            onClick={() => select(key)}
          >
            {Number(key.slice(8))}
          </button>
        ))}
      </div>
    </section>
  );
}

function Year({
  day,
  today,
  select,
}: {
  day: string;
  today: string;
  select: (date: string) => void;
}) {
  return (
    <div className="cal-year" role="group" aria-label="Meses do ano">
      {yearMonths(day).map((month) => {
        const prefix = month.slice(0, 7);
        const title = dateLabel(month, { month: "long" });
        return (
          <button
            key={month}
            aria-label={"Abrir " + dateLabel(month, { month: "long", year: "numeric" })}
            aria-current={day.startsWith(prefix) ? "true" : undefined}
            onClick={() =>
              select(move(day, Number(month.slice(5, 7)) - Number(day.slice(5, 7)), "month"))
            }
          >
            <strong>{title}</strong>
            <span aria-hidden="true" className="cal-mini">
              {days.map((name, index) => (
                <span key={index} className="cal-weekday">
                  {name}
                </span>
              ))}
              {monthCells(month).map((key) => (
                <span
                  key={key}
                  className={key === today && key.startsWith(prefix) ? "cal-today" : ""}
                >
                  {key.startsWith(prefix) ? Number(key.slice(-2)) : null}
                </span>
              ))}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Calendar({ overview = false }: { overview?: boolean }) {
  useAuthStore((s) => s.profile);
  const { generation, data } = getSnapshot();
  return <CalendarPage key={generation} snapshot={data} overview={overview} />;
}

function CalendarPage({ snapshot, overview }: { snapshot: Snapshot; overview: boolean }) {
  const token = useToken();
  const office = useResource(useCallback(() => officeApi(token).availability(), [token]));
  useEffect(() => {
    if (office.data)
      snapshot.policy = { timezone: office.data.timezone, slot_minutes: office.data.slot_minutes };
  }, [office.data, snapshot]);
  const policy = office.data ?? snapshot.policy;
  if (!policy)
    return office.error ? (
      <Failure message={office.error} again={office.retry} />
    ) : (
      <p className="co-wait-status" role="status">
        Abrindo agenda…
      </p>
    );
  return (
    <>
      {office.error && <Failure message={office.error} again={office.retry} />}
      <Agenda
        snapshot={snapshot}
        tz={policy.timezone}
        overview={overview}
        duration={policy.slot_minutes}
      />
    </>
  );
}
function Agenda({
  overview,
  tz,
  duration,
  snapshot,
}: {
  overview: boolean;
  tz: string;
  duration: number;
  snapshot: Snapshot;
}) {
  const token = useToken();
  const name = useAuthStore((s) => s.profile?.fullName);
  const [today, setToday] = useState(() => localTime(new Date(), tz).slice(0, 10));
  const previous =
    !overview && snapshot.selection?.timezone === tz ? snapshot.selection : undefined;
  const [day, setDay] = useState(previous?.day ?? today);
  const [view, setView] = useState<CalendarView>(previous?.view ?? "day");
  useEffect(() => {
    if (!overview) snapshot.selection = { day, view, timezone: tz };
  }, [day, view, tz, snapshot, overview]);
  const [edit, setEdit] = useState<SessionAgendaItem | "new" | null>(null);
  const [saved, setSaved] = useState(false);
  const { busy, run, notice, reset } = useSubmit();
  const owner = useAuthStore((s) => s.profile?.userId);
  const [target, setTarget] = useState<string | null>(null);
  const [targetError, setTargetError] = useState("");
  useFocusEffect(
    useCallback(() => {
      if (!owner || overview) return;
      const id = takeOfficeTarget(owner, "session");
      if (id) {
        setTargetError("");
        setTarget(id);
      }
      return () => setTarget(null);
    }, [owner, overview]),
  );
  useEffect(() => {
    if (!target) return;
    let current = true;
    void sessions.getSession(token, target).then(
      (item) => {
        if (!current || authStore.getState().profile?.userId !== owner) return;
        setView("day");
        setDay(localTime(item.scheduledStartAt, tz).slice(0, 10));
        setSearch("");
        setStatus("");
        setEdit(item);
        setTarget(null);
      },
      () => {
        if (!current) return;
        setTargetError(
          "Não foi possível abrir a consulta do aviso. Confira a agenda ou tente novamente em Notificações.",
        );
        setTarget(null);
      },
    );
    return () => {
      current = false;
    };
  }, [owner, target, token, tz]);
  useEffect(() => {
    if (!saved) return;
    const timeout = setTimeout(() => setSaved(false), 2400);
    return () => clearTimeout(timeout);
  }, [saved]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  useResults(".co-planner .co-sheet, .co-home .co-sheet", day + "/" + view);
  const [segment, setSegment] = useState<Segment | null>(null);
  const [privateNames, hide] = useState(snapshot.privateNames ?? false);
  const displayName = (name: string) => (privateNames ? "Paciente" : name);
  useEffect(() => {
    let timer: number | undefined;
    function sync() {
      clearTimeout(timer);
      if (document.hidden) return;
      const now = new Date();
      const local = localTime(now, tz);
      setToday(local.slice(0, 10));
      // Also resync on visibility change, including a PWA resumed after midnight.
      const nextDay = move(local.slice(0, 10), 1);
      try {
        timer = window.setTimeout(
          sync,
          Date.parse(toInstant(nextDay + "T00:00", tz)) - now.getTime() + 1000,
        );
      } catch {
        timer = window.setTimeout(sync, 3600000);
      }
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [tz]);
  const range = agendaPeriod(day, view);
  const referenceDate = range?.referenceDate;
  const rangeView = range?.view;
  const period = [tz, rangeView, referenceDate].join("|");
  const load = useCallback(async () => {
    const rows = rangeView
      ? await sessions.listAgenda(token, {
          view: rangeView,
          referenceDate,
          timezone: tz,
        })
      : [];
    return { rows, period };
  }, [token, period, rangeView, referenceDate, tz]);
  const { data, error, retry, update } = useResource(load);
  const slot = overview ? "overview" : "calendar";
  useEffect(() => {
    if (data?.period === period && rangeView) snapshot[slot] = data;
  }, [data, slot, snapshot, period, rangeView]);
  const matching = [data, snapshot[slot], snapshot[overview ? "calendar" : "overview"]].find(
    (entry) => entry?.period === period,
  );
  const ready = Boolean(matching);
  const all = matching?.rows ?? [];
  const dayOf = (s: SessionAgendaItem) => localTime(s.scheduledStartAt, tz).slice(0, 10);
  const week = new Set(weekCells(day));
  const entries = all.filter(
    (s) => view === "month" || (view === "week" ? week.has(dayOf(s)) : dayOf(s) === day),
  );
  const groups = appointmentsByStatus(entries);
  const filtered = segment
    ? groups[segment]
    : entries.filter(
        (s) =>
          s.patientName
            .toLocaleLowerCase("pt-BR")
            .includes(search.trim().toLocaleLowerCase("pt-BR")) &&
          (!status || s.status === status),
      );
  const selected =
    view === "year"
      ? day.slice(0, 4)
      : overview || view === "day"
        ? dateLabel(day)
        : view === "month"
          ? dateLabel(day, { month: "long", year: "numeric" })
          : "Semana de " +
            dateLabel(move(day, -((new Date(day).getUTCDay() + 6) % 7)), {
              day: "numeric",
              month: "long",
            });
  const upcoming = all.find((s) => active(s) && Date.parse(s.scheduledStartAt) >= Date.now());
  const navigate = (date: string, nextView: CalendarView = view) => {
    setDay(date);
    setView(nextView);
    setSegment(null);
    setSaved(false);
  };
  const toggleNames = () => {
    snapshot.privateNames = !privateNames;
    hide(!privateNames);
  };
  if (target) return <p role="status">Buscando a consulta…</p>;
  const current = edit && edit !== "new" && (all.find((s) => s.id === edit.id) ?? edit);
  function open(item: SessionAgendaItem) {
    setSaved(false);
    reset();
    setEdit(item);
  }

  function save(payload: SessionActionPayload) {
    if (!current) return;
    void run(async () => {
      try {
        const result = await sessions.applySessionAction(token, current.id, payload);
        if (authStore.getState().tokens?.accessToken !== token) return;
        for (const key of ["calendar", "overview"] as const) {
          const page = snapshot[key];
          if (page) snapshot[key] = applyVisit(page, result);
        }
        update((latest) => latest && applyVisit(latest, result));
        setEdit(null);
        setSaved(true);
      } finally {
        retry();
      }
    });
  }

  return (
    <section className={overview ? "co-home" : "co-planner"}>
      <header className={overview ? undefined : "co-vista"}>
        {overview ? (
          <Landscape key="overview" overview tilt />
        ) : (
          <Landscape key="agenda" scene="agenda" />
        )}
        <div>
          <h1>
            {overview
              ? "Olá, " +
                (name
                  ?.trim()
                  .replace(/^(dra?\.?|profissional)\s+/i, "")
                  .split(" ")[0] || name)
              : "Agenda"}
          </h1>
          <p>
            {overview
              ? dateLabel(today, { weekday: "short", day: "numeric", month: "long" }).replace(
                  ".",
                  "",
                )
              : zoneName(tz)}
          </p>
        </div>
      </header>
      <ScreenAction>
        {!overview && (
          <button
            className="co-quiet"
            aria-pressed={privateNames}
            aria-label={privateNames ? "Mostrar nomes" : "Ocultar nomes"}
            onClick={toggleNames}
          >
            <Icon name={privateNames ? "eye-off-outline" : "eye-outline"} size={18} />
          </button>
        )}

        <button
          className="co-primary"
          onClick={() => {
            setEdit("new");
            setSaved(false);
          }}
        >
          <Icon name="add-outline" size={22} />
          Nova consulta
        </button>
      </ScreenAction>
      {targetError && <Failure message={targetError} />}
      <Presence show={saved}>
        {saved && (
          <p className="co-success cal-success" role="status">
            <Icon name="checkmark-circle-outline" size={18} />
            Agenda atualizada.
          </p>
        )}
      </Presence>
      {error && <Failure message={error} again={retry} />}

      {overview && (
        <Indicators
          loading={!ready}
          groups={groups}
          tz={tz}
          paused={!!current}
          selected={segment}
          select={setSegment}
          privateNames={privateNames}
        />
      )}
      {overview && (
        <div className="co-care">
          <Go path="/psicologo/triagens">
            <Icon name="file-tray-outline" />
            Triagens
          </Go>
          <button className="co-quiet" aria-pressed={privateNames} onClick={toggleNames}>
            <Icon name={privateNames ? "eye-off-outline" : "eye-outline"} size={18} />
            {privateNames ? "Mostrar nomes" : "Ocultar nomes"}
          </button>
        </div>
      )}
      <div className={overview ? "co-split" : ""}>
        <div className="co-sheet">
          <MotionLayout>
            {!overview && (
              <div className="cal-switch" role="group" aria-label="Período">
                {(Object.keys(viewLabels) as CalendarView[]).map((v) => (
                  <button key={v} onClick={() => navigate(day, v)} aria-pressed={view === v}>
                    {viewLabels[v]}
                  </button>
                ))}
              </div>
            )}
            <div className="cal-nav">
              <button
                className="co-quiet"
                aria-label="Anterior"
                onClick={() => navigate(move(day, -1, view))}
              >
                <Icon name="chevron-back" />
              </button>
              <strong aria-live="polite">
                {overview && day === today ? "Agenda de hoje" : selected}
              </strong>
              <button
                className="co-quiet"
                aria-label="Próximo"
                onClick={() => navigate(move(day, 1, view))}
              >
                <Icon name="chevron-forward" />
              </button>
            </div>
            {overview && (
              <div className="co-week">
                <CalendarGrid compact="week" day={day} select={navigate} sessions={all} tz={tz} />
              </div>
            )}
            {(!overview || day !== today) && (
              <div className="cal-jump">
                <button onClick={() => navigate(today)} aria-label="Hoje">
                  <Icon name="today-outline" size={18} /> Hoje
                </button>
                {!overview && (
                  <label className="cal-date">
                    <span aria-hidden="true">{day.split("-").reverse().join("/")}</span>
                    <Icon name="calendar-outline" size={17} />
                    <input
                      type="date"
                      aria-label="Data"
                      value={day}
                      onChange={(e) => {
                        if (e.target.value) navigate(e.target.value);
                      }}
                    />
                  </label>
                )}
              </div>
            )}
            {!overview && view === "year" && (
              <Year
                day={day}
                today={today}
                select={(date) => {
                  navigate(date, "month");
                }}
              />
            )}
            {!overview && view !== "year" && (
              <>
                {view !== "day" && (
                  <CalendarGrid
                    compact={view}
                    day={day}
                    tz={tz}
                    sessions={filtered}
                    select={(date) => {
                      navigate(date, "day");
                    }}
                  />
                )}
                <div className="co-actions">
                  <input
                    type="search"
                    aria-label="Buscar paciente"
                    placeholder="Buscar paciente"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <select
                    aria-label="Filtrar situação"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option value="">Todas as situações</option>
                    {Object.entries(captions).map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            {segment && (
              <div className="mi-filter">
                <span role="status">
                  {segment} · {filtered.length}
                </span>
                <button className="co-quiet" onClick={() => setSegment(null)}>
                  Ver todas <Icon name="close-outline" size={16} />
                </button>
              </div>
            )}
            {view !== "year" && ready && !filtered.length && (
              <div className="co-empty">
                <Icon name="calendar-clear-outline" size={32} />
                <div role="status">
                  {entries.length ? "Nenhuma consulta encontrada" : "Agenda livre"}
                </div>
                {entries.length > 0 && <p>Revise os filtros.</p>}
              </div>
            )}
            {view !== "year" && !ready && !error && (
              <p className="co-wait-status" role="status">
                Carregando horários…
              </p>
            )}
            {filtered.map((s, index) => {
              const start = localTime(s.scheduledStartAt, tz),
                end = localTime(s.scheduledEndAt, tz);
              return (
                <div key={s.id}>
                  {view !== "day" && (!index || dayOf(filtered[index - 1]) !== dayOf(s)) && (
                    <strong className="co-subtitle">{dateLabel(dayOf(s))}</strong>
                  )}
                  <button className="co-event" aria-haspopup="dialog" onClick={() => open(s)}>
                    <span className="co-time">
                      {start.slice(11)}
                      <span>{end.slice(11)}</span>
                    </span>
                    <span className="co-name">
                      {displayName(s.patientName)}
                      <span>
                        <Icon
                          name={
                            s.locationMode === "online" ? "videocam-outline" : "location-outline"
                          }
                          size={16}
                        />
                        {modes[s.locationMode]}
                        {(s.hasPatientObservation || s.absenceJustifiedAt) && (
                          <span className="vs-hint">
                            <Icon name="chatbubble-outline" size={15} />
                            <span className="co-sr">Mensagem do paciente</span>
                          </span>
                        )}
                      </span>
                      {s.patientResponse === "declined" && (
                        <span className="vs-declined">Paciente recusou</span>
                      )}
                    </span>
                    <span className={"co-chip " + s.status}>{captions[s.status]}</span>
                    <Icon name="chevron-forward" size={17} />
                  </button>
                </div>
              );
            })}
            {overview && (
              <footer className="co-full-calendar">
                <Go path="/psicologo/agenda">
                  Ver agenda completa
                  <Icon name="arrow-forward" />
                </Go>
              </footer>
            )}
          </MotionLayout>
        </div>
        {overview && (
          <div className="co-aside">
            <CalendarGrid day={day} select={navigate} sessions={all} tz={tz} />
            {upcoming && (
              <button className="co-next" aria-haspopup="dialog" onClick={() => open(upcoming)}>
                <small>Próxima neste mês</small>
                <strong>{displayName(upcoming.patientName)}</strong>
                <span>
                  {dateLabel(dayOf(upcoming), { day: "numeric", month: "long" })} ·{" "}
                  {localTime(upcoming.scheduledStartAt, tz).slice(11)}
                </span>
              </button>
            )}
            <Go path="/psicologo/sessao?modo=original">
              Comparar indicadores
              <Icon name="stats-chart-outline" />
            </Go>
          </div>
        )}
      </div>
      {edit === "new" && (
        <NewVisit
          day={day}
          tz={tz}
          duration={duration}
          close={() => {
            setEdit(null);
            retry();
          }}
          done={() => {
            setEdit(null);
            setSaved(true);
            retry();
          }}
        />
      )}
      <Presence show={!!current} mode="panel">
        {current && (
          <Dialog title={current.patientName} busy={busy} close={() => setEdit(null)}>
            <Visit
              key={current.id}
              item={current}
              tz={tz}
              duration={duration}
              busy={busy}
              save={save}
              clear={reset}
            />
            {notice}
          </Dialog>
        )}
      </Presence>
    </section>
  );
}
