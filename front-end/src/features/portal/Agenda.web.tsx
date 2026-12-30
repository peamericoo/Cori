import { DiaryCard } from "../journal/Mood.web";
import { Landscape } from "../office/Landscape.web";
import { Month } from "./Month.web";
import { useMemo, useState, type ReactNode } from "react";
import { Review } from "../office/Flow.web";
import { Icon } from "../office/ui.web";
import { clock, format, groupSlots, partition, type Home, type Slot, type Visit } from "./model";

const states: Record<string, string> = {
  scheduled: "Agendada",
  confirmed: "Confirmada",
  canceled: "Cancelada",
  rescheduled: "Reagendada",
  completed: "Realizada",
  no_show: "Ausência",
};
const modes: Record<string, string> = {
  online: "Online",
  presential: "Presencial",
  hybrid: "Híbrida",
};
export type Intent = {
  visit?: Visit;
  title: string;
  detail: ReactNode;
  label: string;
  success: string;
  path: string;
  payload?: unknown;
  method?: string;
  key?: string;
  danger?: boolean;
  after?: () => void;
  onConflict?: () => void;
};
type Props = { data: Home; ask: (i: Intent) => void; change: (v?: Visit) => void };
export function summary(slot: Slot, zone: string) {
  return (
    format(slot.scheduled_start_at, zone) +
    " · " +
    clock(slot.scheduled_start_at, zone) +
    " às " +
    clock(slot.scheduled_end_at, zone)
  );
}
export function zoneLabel(zone: string) {
  return zone.replaceAll("_", " ").split("/").slice(-1)[0].replace("Sao Paulo", "São Paulo");
}
export function Agenda({
  data,
  ask,
  change,
  materials,
  journal,
  focus,
  back,
}: Props & {
  journal: (mood?: number) => void;
  materials: () => void;
  focus?: string;
  back: () => void;
}) {
  const counts = data.pending_materials;
  const pending =
    counts &&
    [
      counts.activities
        ? counts.activities === 1
          ? "1 atividade"
          : counts.activities + " atividades"
        : "",
      counts.forms ? (counts.forms === 1 ? "1 formulário" : counts.forms + " formulários") : "",
    ]
      .filter(Boolean)
      .join(" e ");
  const now = Date.now();
  const { future, history } = partition(data.sessions, now);
  const zone = data.timezone;
  const [showHistory, toggle] = useState(false);
  function appointment(v: Visit, first: boolean, upcoming: boolean) {
    const allowed = Date.parse(v.scheduled_start_at) - now >= data.notice_hours * 3600000;
    function action(cancel: boolean) {
      ask({
        visit: v,
        title: cancel ? "Cancelar consulta?" : "Confirmar presença?",
        detail:
          summary(v, zone) +
          " · Horário de " +
          zoneLabel(zone) +
          (cancel ? ". O horário ficará livre para outra pessoa." : ""),
        label: cancel ? "Sim, cancelar" : "Sim, confirmar",
        success: cancel ? "Consulta cancelada." : "Presença confirmada.",
        path: "/v1/patient/sessions/" + v.id + "/actions",
        payload: { action: cancel ? "cancel" : "confirm", expected_updated_at: v.updated_at },
        key: crypto.randomUUID(),
        danger: cancel,
      });
    }
    return (
      <article key={v.id} className={first ? "pt-hero" : "pt-visit"} data-visit={v.status}>
        {first ? (
          <div className="pt-scene">
            <Landscape tilt />
            <small>Próxima consulta</small>
            <time dateTime={v.scheduled_start_at}>
              {clock(v.scheduled_start_at, zone)} <span>– {clock(v.scheduled_end_at, zone)}</span>
            </time>
            <p>
              {format(v.scheduled_start_at, zone, {
                weekday: "short",
                day: "numeric",
                month: "short",
              }).replaceAll(".", "")}{" "}
              · {modes[v.location_mode]}
            </p>
            <span className="pt-tag">
              <Icon
                name={v.status === "confirmed" ? "checkmark-circle" : "calendar-outline"}
                size={16}
              />
              {states[v.status]}
            </span>
          </div>
        ) : (
          <>
            <div className="pt-row">
              <strong>{format(v.scheduled_start_at, zone, { dateStyle: "medium" })}</strong>
              <span className="pt-tag">{states[v.status]}</span>
            </div>
            <div className="pt-time">
              <Icon name="time-outline" />
              {clock(v.scheduled_start_at, zone)} – {clock(v.scheduled_end_at, zone)} ·{" "}
              {modes[v.location_mode]}
            </div>
          </>
        )}
        {upcoming && (
          <div className="pt-actions">
            {v.status !== "confirmed" && (
              <button className="co-primary" onClick={() => action(false)}>
                <Icon name="checkmark-outline" />
                Confirmar presença
              </button>
            )}
            {allowed ? (
              <>
                <button onClick={() => change(v)}>
                  <Icon name="swap-horizontal-outline" />
                  Reagendar
                </button>
                <button className="co-quiet" onClick={() => action(true)}>
                  Cancelar
                </button>
              </>
            ) : (
              <p>Faltam menos de {data.notice_hours} h. Para mudar, fale com o consultório.</p>
            )}
          </div>
        )}
      </article>
    );
  }
  if (focus) {
    const item = data.sessions.find((v) => v.id === focus);
    return (
      <>
        {item ? (
          appointment(item, false, future.includes(item))
        ) : (
          <p role="status">Esta consulta já não está disponível.</p>
        )}
        <button onClick={back}>
          <Icon name="arrow-back-outline" />
          Voltar aos avisos
        </button>
      </>
    );
  }
  return (
    <>
      {future.length ? (
        appointment(future[0], true, true)
      ) : (
        <div className="pt-empty">
          <img alt="" src="/guide/cori9.png" />
          <p>Agenda livre</p>
        </div>
      )}
      <DiaryCard show={journal} />
      {pending && (
        <button className="pt-between" onClick={materials}>
          <span className="pt-tile">
            <Icon name="albums-outline" size={24} />
          </span>
          <span>
            <strong>Entre consultas</strong>
            <span>{pending}</span>
          </span>
          <Icon name="chevron-forward-outline" />
        </button>
      )}
      <button className="pt-book" onClick={() => change()}>
        <Icon name="add-outline" size={23} />
        Agendar consulta
      </button>
      <Month visits={data.sessions} zone={zone} states={states} />
      {future.length > 1 && (
        <section>
          <span className="muted">Próximas consultas</span>
          {future.slice(1).map((v) => appointment(v, false, true))}
        </section>
      )}
      <section>
        <button
          className="co-quiet pt-history"
          aria-expanded={showHistory}
          onClick={() => toggle(!showHistory)}
        >
          <Icon name="time-outline" />
          Histórico de consultas
          <Icon name={showHistory ? "chevron-up-outline" : "chevron-down-outline"} />
        </button>
        {showHistory &&
          (history.length ? (
            history.map((v) => appointment(v, false, false))
          ) : (
            <p>Você ainda não tem consultas no histórico.</p>
          ))}
      </section>
    </>
  );
}
export function Schedule({
  data,
  ask,
  original,
  back,
  interact,
}: {
  data: Home;
  ask: Props["ask"];
  original?: Visit;
  back: () => void;
  interact: () => void;
}) {
  const zone = data.timezone;
  const days = useMemo(() => groupSlots(data.slots, zone), [data.slots, zone]);
  const key = (slot: Slot) => format(slot.scheduled_start_at, zone, { dateStyle: "short" });
  const [choice, choose] = useState<Slot>();
  const [choosingTime, setChoosingTime] = useState(false);
  const [last, remember] = useState<string>();
  const selected = choice ? days.find((day) => key(day[0]) === key(choice)) : days[0];
  const mode = modes[original?.location_mode ?? data.service_modality];
  function select(slot: Slot) {
    remember(slot.scheduled_start_at);
    const path = "/v1/patient/sessions";
    ask({
      visit: original,
      title: original ? "Revisar troca" : "Revisar reserva",
      detail: (
        <>
          <Review
            rows={[
              ...(original ? [["Horário atual", summary(original, zone)] as [string, string]] : []),
              [original ? "Novo horário" : "Consulta", summary(slot, zone)],
              ["Fuso horário", zoneLabel(zone)],
              ["Modalidade", mode],
            ]}
          />
          {!!data.notice_hours && (
            <p>
              Para alterar ou cancelar, avise com pelo menos {data.notice_hours} h de antecedência.
            </p>
          )}
        </>
      ),
      label: original ? "Confirmar troca" : "Confirmar reserva",
      success: original ? "Consulta reagendada." : "Consulta agendada.",
      path: original ? path + "/" + original.id + "/actions" : path,
      payload: original
        ? { ...slot, action: "reschedule", expected_updated_at: original.updated_at }
        : slot,
      key: crypto.randomUUID(),
      after: back,
    });
  }
  return (
    <section className="pt-stack pt-schedule">
      <h1 tabIndex={-1} aria-live="polite">
        {choosingTime && choice
          ? format(choice.scheduled_start_at, zone)
          : original
            ? "Para qual dia?"
            : "Qual é o melhor dia?"}
      </h1>
      {original && <p>Horário atual · {summary(original, zone)}</p>}
      {!choosingTime || !choice ? (
        <>
          {!days.length ? (
            <p>
              Nenhum horário livre nos próximos 31 dias. Fale com o consultório para combinar outra
              data.
            </p>
          ) : (
            <div className="pt-days" role="group" aria-label="Dias disponíveis">
              {days.map((day) => {
                const iso = day[0].scheduled_start_at;
                return (
                  <button
                    key={iso}
                    aria-label={format(iso, zone)}
                    aria-pressed={day === selected}
                    onClick={() => {
                      if (!choice || key(day[0]) !== key(choice)) remember(undefined);
                      choose(day[0]);
                      setChoosingTime(true);
                      interact();
                    }}
                  >
                    {format(iso, zone, { weekday: "short" }).replace(".", "")}
                    <strong>{format(iso, zone, { day: "2-digit" })}</strong>
                    {format(iso, zone, { month: "short" }).replace(".", "")}
                  </button>
                );
              })}
            </div>
          )}
          <button className="co-quiet" onClick={back}>
            <Icon name="arrow-back-outline" />
            {original ? "Manter horário atual" : "Voltar ao início"}
          </button>
        </>
      ) : (
        <>
          <p className="pt-zone">
            <Icon name="globe-outline" size={16} />
            Horário de {zoneLabel(zone)}
          </p>
          {selected ? (
            <div className="pt-times" role="group" aria-label="Horários disponíveis">
              {selected.map((slot) => (
                <button
                  key={slot.scheduled_start_at}
                  aria-pressed={last === slot.scheduled_start_at}
                  onClick={() => select(slot)}
                >
                  {clock(slot.scheduled_start_at, zone)}
                </button>
              ))}
            </div>
          ) : (
            <p role="status">Não há mais vagas em {key(choice)}. Escolha outro dia.</p>
          )}
          <button
            onClick={() => {
              setChoosingTime(false);
              interact();
            }}
          >
            <Icon name="arrow-back-outline" />
            Escolher outro dia
          </button>
        </>
      )}
    </section>
  );
}
