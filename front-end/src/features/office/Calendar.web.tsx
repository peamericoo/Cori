import { useCallback, useEffect, useRef, useState } from "react";
import { createSessionsApiClient } from "../sessions/api/sessionsApiClient";
import type {
  SessionAgendaItem,
  AgendaView,
  SessionAction,
  SessionLocationMode,
} from "../sessions/api/types";
import { createPatientsApiClient } from "../patients/api/patientsApiClient";
import { useAuthStore } from "../auth/hooks/useAuthStore";
import { officeApi } from "./admin";
import { dateLabel, localTime, monthCells, move, toInstant } from "./dates";
import { Icon, Dialog, Go, useResource, useSubmit, useToken, Failure } from "./ui.web";

const sessions = createSessionsApiClient();
const patients = createPatientsApiClient();
const captions = {
  scheduled: "Agendada",
  rescheduled: "Reagendada",
  confirmed: "Confirmada",
  completed: "Realizada",
  canceled: "Cancelada",
  no_show: "Falta",
};
const actions = {
  confirm: "Confirmar",
  reschedule: "Reagendar",
  cancel: "Cancelar consulta",
  complete: "Registrar presença",
  no_show: "Registrar falta",
};
const modes = { online: "Online", presential: "Presencial", hybrid: "Híbrida" };
const days = ["S", "T", "Q", "Q", "S", "S", "D"];
const active = (s: SessionAgendaItem) =>
  ["confirmed", "scheduled", "rescheduled"].includes(s.status);
const viewLabels = { day: "Dia", week: "Semana", month: "Mês" };

function Editor({
  item,
  day,
  tz,
  close,
  done,
  duration,
}: {
  item?: SessionAgendaItem;
  day: string;
  tz: string;
  duration: number;
  close: () => void;
  done: () => void;
}) {
  const token = useToken();
  const contacts = useResource(
    useCallback(() => (item ? Promise.resolve([]) : patients.list(token)), [token, item]),
    false,
  );
  const previousSeries = useRef<{ request: string; key: string } | null>(null);
  const [action, choose] = useState<SessionAction | "create" | null>(item ? null : "create");
  const [issue, warn] = useState("");
  const { run, busy, notice, reset } = useSubmit();
  const initialStart = item ? localTime(item.scheduledStartAt, tz) : day + "T09:00";
  const initialEnd = item
    ? localTime(item.scheduledEndAt, tz)
    : localTime(new Date(Date.parse(toInstant(initialStart, tz)) + duration * 60000), tz);
  const scheduling = action === "create" || action === "reschedule";
  const history = useResource(
    useCallback(
      () => (item ? sessions.listSessionTimelineEvents(token, item.id) : Promise.resolve([])),
      [item, token],
    ),
    false,
  );
  return (
    <Dialog title={item?.patientName ?? "Nova consulta"} close={close} busy={busy}>
      {item && (
        <p>
          {dateLabel(initialStart.slice(0, 10))} · {initialStart.slice(11)} – {initialEnd.slice(11)}{" "}
          · {captions[item.status]}
        </p>
      )}
      {item && action === null && (
        <>
          {active(item) && (
            <div className="co-actions">
              {item.status !== "confirmed" && (
                <button onClick={() => choose("confirm")}>
                  <Icon name="checkmark-outline" />
                  Confirmar
                </button>
              )}
              <button onClick={() => choose("reschedule")}>
                <Icon name="calendar-outline" />
                Reagendar
              </button>
              {Date.parse(item.scheduledStartAt) <= Date.now() && (
                <>
                  <button onClick={() => choose("complete")}>
                    <Icon name="person-outline" />
                    Registrar presença
                  </button>
                  <button onClick={() => choose("no_show")}>
                    <Icon name="person-remove-outline" />
                    Registrar falta
                  </button>
                </>
              )}
              <button className="danger" onClick={() => choose("cancel")}>
                <Icon name="close-circle-outline" />
                Cancelar consulta
              </button>
            </div>
          )}
          <h3>Histórico administrativo</h3>
          {history.error && <Failure message={history.error} again={history.retry} />}
          {history.data?.map((entry) => (
            <p key={entry.id}>
              {localTime(entry.createdAt, tz).replace("T", " às ")} ·{" "}
              {eventLabels[entry.eventType] ?? "Registro atualizado"}
            </p>
          ))}
          {history.data?.length === 0 && <p>Sem eventos registrados.</p>}
        </>
      )}
      {action && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            warn("");
            const fields = new FormData(e.currentTarget);
            let from: string | undefined, to: string | undefined;
            if (scheduling) {
              try {
                from = toInstant(String(fields.get("start")), tz);
                to = toInstant(String(fields.get("end")), tz);
              } catch {
                warn("Escolha uma data válida, sem mudança de fuso.");
                return;
              }
              if (to <= from) {
                warn("O término deve ser posterior ao início.");
                return;
              }
            }
            if (action === "cancel" && !String(fields.get("reason")).trim()) {
              warn("Inclua um motivo administrativo.");
              return;
            }
            void run(async () => {
              if (action === "create") {
                const single = {
                  patientId: String(fields.get("patient")),
                  scheduledStartAt: from!,
                  scheduledEndAt: to!,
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
              } else if (item) {
                await sessions.applySessionAction(token, item.id, {
                  action,
                  expectedUpdatedAt: item.updatedAt,
                  scheduledStartAt: from,
                  scheduledEndAt: to,
                  reason: fields.get("reason")?.toString(),
                });
              }
              done();
            });
          }}
        >
          {!item && (
            <>
              {contacts.error && <Failure message={contacts.error} again={contacts.retry} />}
              {contacts.data?.length === 0 && (
                <Go path="/psicologo/pacientes">Cadastre um paciente primeiro</Go>
              )}
              <label>
                Paciente
                <select name="patient" required defaultValue="">
                  <option value="" disabled>
                    Escolha um paciente
                  </option>
                  {contacts.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Modalidade
                <select name="mode">
                  {Object.entries(modes).map(([id, text]) => (
                    <option key={id} value={id}>
                      {text}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {!item && (
            <label>
              Repetição
              <select name="count" defaultValue="1">
                <option value="1">Somente esta consulta</option>
                {Array.from({ length: 11 }, (_, i) => (
                  <option key={i} value={i + 2}>
                    {i + 2} consultas semanais, incluindo a primeira
                  </option>
                ))}
              </select>
            </label>
          )}
          {scheduling && (
            <>
              <label>
                Início
                <input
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
                      /* partial date */
                    }
                  }}
                />
              </label>
              <label>
                Término
                <input type="datetime-local" name="end" required defaultValue={initialEnd} />
              </label>
              <p>Horários em {tz.replaceAll("_", " ")}.</p>
            </>
          )}
          {action === "cancel" && (
            <label>
              Motivo administrativo
              <input
                name="reason"
                required
                maxLength={500}
                placeholder="Não inclua informações clínicas"
              />
            </label>
          )}
          {item && <p>Deseja prosseguir com esta alteração?</p>}
          {issue && <Failure message={issue} />}
          {notice}
          <footer>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                reset();
                warn("");
                if (item) choose(null);
                else close();
              }}
            >
              Voltar
            </button>
            <button type="submit" className="co-primary" disabled={busy}>
              {busy ? "Salvando…" : action === "create" ? "Agendar" : actions[action]}
            </button>
          </footer>
        </form>
      )}
    </Dialog>
  );
}
const eventLabels: Record<string, string> = {
  session_created: "Agendamento",
  session_confirmed: "Confirmação",
  session_confirmed_by_psychologist: "Confirmação pela profissional",
  session_confirmed_by_patient: "Confirmação pelo paciente",
  session_rescheduled: "Reagendamento",
  session_canceled: "Cancelamento",
  session_completed: "Atendimento realizado",
  session_no_show: "Falta",
};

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
  const cells =
    compact === "week"
      ? days.map((_, index) => move(day, index - ((new Date(day).getUTCDay() + 6) % 7)))
      : monthCells(day);
  return (
    <section className={compact ? "co-inline-calendar" : "co-month"}>
      {!compact && (
        <header>
          <h2>{dateLabel(day, { month: "long", year: "numeric" })}</h2>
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

export function Calendar({ overview = false }: { overview?: boolean }) {
  const token = useToken();
  const office = useResource(useCallback(() => officeApi(token).availability(), [token]));
  if (office.error) return <Failure message={office.error} again={office.retry} />;
  if (!office.data) return <p role="status">Abrindo agenda…</p>;
  return (
    <Agenda tz={office.data.timezone} overview={overview} duration={office.data.slot_minutes} />
  );
}
function Agenda({ overview, tz, duration }: { overview: boolean; tz: string; duration: number }) {
  const token = useToken();
  const name = useAuthStore((s) => s.profile?.fullName);
  const [today, setToday] = useState(() => localTime(new Date(), tz).slice(0, 10));
  const [day, setDay] = useState(today);
  const [view, setView] = useState<AgendaView>("day");
  const [edit, setEdit] = useState<SessionAgendaItem | "new" | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const timeout = setTimeout(() => setSaved(false), 2400);
    return () => clearTimeout(timeout);
  }, [saved]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    const update = () => setToday(localTime(new Date(), tz).slice(0, 10));
    update();
    const timer = setInterval(update, 60000);
    return () => clearInterval(timer);
  }, [tz]);
  const load = useCallback(async () => {
    const rows = await sessions.listAgenda(token, {
      view: overview ? "month" : view,
      referenceDate: day,
      timezone: tz,
    });
    return { rows, view, day };
  }, [token, overview, view, day, tz]);
  const { data, error, retry } = useResource(load);
  const ready = data && data.day === day && data.view === view;
  const all = ready ? data.rows : [];
  const dayOf = (s: SessionAgendaItem) => localTime(s.scheduledStartAt, tz).slice(0, 10);
  const entries = all.filter((s) => !overview || dayOf(s) === day);
  const filtered = entries.filter(
    (s) =>
      s.patientName.toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR")) &&
      (!status || s.status === status),
  );
  const selected =
    overview || view === "day"
      ? dateLabel(day)
      : view === "month"
        ? dateLabel(day, { month: "long", year: "numeric" })
        : "Semana de " +
          dateLabel(move(day, -((new Date(day).getUTCDay() + 6) % 7)), {
            day: "numeric",
            month: "long",
          });
  const upcoming = all.find((s) => active(s) && Date.parse(s.scheduledStartAt) >= Date.now());
  const navigate = (date: string) => {
    setDay(date);
    setSaved(false);
  };
  return (
    <section className={overview ? "co-home" : "co-planner"}>
      <header>
        {overview && <img className="co-forest" src="/serra.webp" alt="" />}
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
              : tz.replace("America/", "").replaceAll("_", " ")}
          </p>
        </div>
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
      </header>
      {saved && (
        <p className="co-success" role="status">
          Agenda atualizada.
        </p>
      )}
      {error && <Failure message={error} again={retry} />}
      {!ready && !error && <p role="status">Carregando horários…</p>}
      {overview && ready && (
        <div className="co-metrics">
          <div>
            <Icon name="calendar-outline" />
            <span>Consultas</span>
            <strong>
              {entries.filter((s) => !["canceled", "no_show"].includes(s.status)).length}
            </strong>
          </div>
          <div>
            <Icon name="checkmark-circle-outline" />
            <span>Confirmadas</span>
            <strong>{entries.filter((s) => s.status === "confirmed").length}</strong>
          </div>
          <div>
            <Icon name="time-outline" />
            <span>Pendentes</span>
            <strong>
              {entries.filter((s) => ["rescheduled", "scheduled"].includes(s.status)).length}
            </strong>
          </div>
        </div>
      )}
      {overview && (
        <div className="co-care">
          <Go path="/psicologo/triagens">
            <Icon name="file-tray-outline" />
            Triagens
          </Go>
          <Go path="/psicologo/atividades">
            <Icon name="albums-outline" />
            Atividades
          </Go>
          <Go path="/psicologo/formularios">
            <Icon name="reader-outline" />
            Formulários
          </Go>
        </div>
      )}
      <div className={overview ? "co-split" : ""}>
        <div className="co-sheet">
          <header>
            <div>
              <h2>
                {day === today && view === "day"
                  ? overview
                    ? "Agenda de hoje"
                    : "Hoje"
                  : selected}
              </h2>
            </div>
            <div className="co-actions">
              <button
                className="co-quiet"
                aria-label="Anterior"
                onClick={() => navigate(move(day, -1, view))}
              >
                <Icon name="chevron-back" />
              </button>
              <button className="co-to-today" onClick={() => navigate(today)} aria-label="Hoje">
                <Icon name="today-outline" size={18} />
              </button>
              <button
                className="co-quiet"
                aria-label="Próximo"
                onClick={() => navigate(move(day, 1, view))}
              >
                <Icon name="chevron-forward" />
              </button>
            </div>
          </header>
          {overview && (
            <div className="co-week">
              <CalendarGrid compact="week" day={day} select={navigate} sessions={all} tz={tz} />
            </div>
          )}
          {!overview && (
            <>
              <div className="co-actions">
                {(Object.keys(viewLabels) as AgendaView[]).map((v) => (
                  <button key={v} onClick={() => setView(v)} aria-pressed={view === v}>
                    {viewLabels[v]}
                  </button>
                ))}
                <input
                  type="date"
                  aria-label="Data"
                  value={day}
                  onChange={(e) => {
                    if (e.target.value) navigate(e.target.value);
                  }}
                />
              </div>
              {view !== "day" && (
                <CalendarGrid
                  compact={view}
                  day={day}
                  tz={tz}
                  sessions={filtered}
                  select={(date) => {
                    navigate(date);
                    setView("day");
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
          {ready && !filtered.length && (
            <div className="co-empty">
              <Icon name="calendar-clear-outline" size={32} />
              <h3>{entries.length ? "Nenhuma consulta encontrada" : "Agenda livre"}</h3>
              {entries.length > 0 && <p>Revise os filtros.</p>}
            </div>
          )}
          {filtered.map((s, index) => {
            const start = localTime(s.scheduledStartAt, tz),
              end = localTime(s.scheduledEndAt, tz);
            return (
              <div key={s.id}>
                {view !== "day" && (!index || dayOf(filtered[index - 1]) !== dayOf(s)) && (
                  <h3 className="co-subtitle">{dateLabel(dayOf(s))}</h3>
                )}
                <button
                  className="co-event"
                  onClick={() => {
                    setEdit(s);
                    setSaved(false);
                  }}
                >
                  <span className="co-time">
                    {start.slice(11)}
                    <span>{end.slice(11)}</span>
                  </span>
                  <span className="co-name">
                    {s.patientName}
                    <span>
                      <Icon
                        name={s.locationMode === "online" ? "videocam-outline" : "location-outline"}
                        size={16}
                      />
                      {modes[s.locationMode]}
                    </span>
                  </span>
                  <span className={"co-chip " + s.status}>{captions[s.status]}</span>
                  <Icon name="chevron-forward" size={17} />
                </button>
              </div>
            );
          })}
          <footer>
            {overview ? (
              <Go path="/psicologo/agenda">
                Ver agenda completa
                <Icon name="arrow-forward" />
              </Go>
            ) : (
              <Go path="/psicologo/agenda?modo=original">
                Calendário com atividades e formulários
                <Icon name="arrow-forward" />
              </Go>
            )}
          </footer>
        </div>
        {overview && (
          <div className="co-aside">
            <CalendarGrid day={day} select={navigate} sessions={all} tz={tz} />
            {upcoming && (
              <button className="co-next" onClick={() => setEdit(upcoming)}>
                <small>Próxima neste mês</small>
                <strong>{upcoming.patientName}</strong>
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
      {edit && (
        <Editor
          item={edit === "new" ? undefined : edit}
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
    </section>
  );
}
