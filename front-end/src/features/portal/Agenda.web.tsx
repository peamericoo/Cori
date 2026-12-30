import { Month } from "./Month.web";
import { useMemo, useState } from "react";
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
  detail: string;
  label: string;
  success: string;
  path: string;
  payload?: unknown;
  method?: string;
  key?: string;
  danger?: boolean;
  after?: () => void;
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
export function Agenda({ data, ask, change, materials }: Props & { materials: () => void }) {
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
        detail: summary(v, zone) + (cancel ? ". O horário ficará livre para outra pessoa." : ""),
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
            <img src="/serra.webp" alt="" />
            <small>Próxima consulta</small>
            <h2>
              {clock(v.scheduled_start_at, zone)} <span>– {clock(v.scheduled_end_at, zone)}</span>
            </h2>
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
              <p>
                <Icon name="information-circle-outline" size={17} /> Mudanças em menos de{" "}
                {data.notice_hours} h só com o consultório.
              </p>
            )}
          </div>
        )}
      </article>
    );
  }
  return (
    <>
      {future.length ? (
        appointment(future[0], true, true)
      ) : (
        <div className="pt-empty">
          <img alt="" src="/guide/cori9.png" />
          <h2>Agenda livre</h2>
        </div>
      )}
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
          <h2>Mais adiante</h2>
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
}: {
  data: Home;
  ask: Props["ask"];
  original?: Visit;
  back: () => void;
}) {
  const zone = data.timezone;
  const days = useMemo(() => groupSlots(data.slots, zone), [data.slots, zone]);
  const key = (slot: Slot) => format(slot.scheduled_start_at, zone, { dateStyle: "short" });
  const [choice, choose] = useState(() => (days.length ? key(days[0][0]) : ""));
  const selected = choice ? days.find((day) => key(day[0]) === choice) : days[0];
  function select(slot: Slot) {
    const path = "/v1/patient/sessions";
    ask({
      visit: original,
      title: original ? "Trocar horário?" : "Reservar este horário?",
      detail:
        (original
          ? "De " + summary(original, zone) + " para "
          : "Consulta " + modes[data.service_modality].toLowerCase() + " em ") +
        summary(slot, zone) +
        ". " +
        (data.notice_hours
          ? "Alterações com pelo menos " + data.notice_hours + " h de antecedência."
          : ""),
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
    <section className="pt-stack">
      {original && (
        <>
          <p>Horário atual · {summary(original, zone)}</p>
          <button onClick={back}>
            <Icon name="arrow-back-outline" />
            Manter horário atual
          </button>
        </>
      )}
      {!days.length ? (
        <p>
          Não há horários livres nos próximos 31 dias. Fale com o consultório para combinar outra
          data.
        </p>
      ) : (
        <>
          <h2 className="co-sr">Escolha o dia</h2>
          <div className="pt-days">
            {days.map((day) => {
              const iso = day[0].scheduled_start_at;
              return (
                <button
                  key={iso}
                  aria-label={format(iso, zone)}
                  aria-pressed={day === selected}
                  onClick={() => choose(key(day[0]))}
                >
                  {format(iso, zone, { weekday: "short" }).replace(".", "")}
                  <strong>{format(iso, zone, { day: "2-digit" })}</strong>
                  {format(iso, zone, { month: "short" }).replace(".", "")}
                </button>
              );
            })}
          </div>
          {!selected ? (
            <p role="status">Não há mais vagas em {choice}. Escolha outro dia.</p>
          ) : (
            <>
              <h2 aria-live="polite">{format(selected[0].scheduled_start_at, zone)}</h2>
              <div className="pt-times">
                {selected.map((slot) => (
                  <button key={slot.scheduled_start_at} onClick={() => select(slot)}>
                    {clock(slot.scheduled_start_at, zone)}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
