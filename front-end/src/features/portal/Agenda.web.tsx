import { Disclosure } from "../office/Disclosure.web";
import { MotionLayout } from "../office/Motion.web";
import { useResults } from "../office/Cascade.web";
import { ScreenAction } from "../office/ActionDock.web";
import { useEffect, useState, type ReactNode } from "react";
import { DiaryCard } from "../journal/Mood.web";
import { Presence } from "../office/Motion.web";
import { Icon, type IconName } from "../office/ui.web";
import { Month } from "./Month.web";
import {
  clock,
  format,
  partition,
  patientOptions,
  visitLabel,
  type Home,
  type PatientAction,
  type Visit,
} from "./model";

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
  payload?: Record<string, unknown>;
  method?: string;
  key?: string;
  danger?: boolean;
  after?: () => void;
  message?: { label: string; required: boolean };
};
type Props = { data: Home; ask: (i: Intent) => void };
export function zoneLabel(zone: string) {
  return zone.replaceAll("_", " ").split("/").slice(-1)[0].replace("Sao Paulo", "São Paulo");
}
const reply: Record<
  PatientAction,
  { title: string; label: string; success: string; note: string; icon: IconName }
> = {
  confirm: {
    title: "Confirmar presença?",
    label: "Confirmar presença",
    success: "Presença confirmada.",
    note: "Sua psicóloga receberá a confirmação.",
    icon: "checkmark-outline",
  },
  decline: {
    title: "Recusar este horário?",
    label: "Recusar horário",
    success: "Recusa enviada à psicóloga.",
    note: "A psicóloga recebe sua resposta e decide se propõe outra data. O horário continua reservado.",
    icon: "close-circle-outline",
  },
  observe: {
    title: "Enviar observação",
    label: "Enviar observação",
    success: "Observação enviada.",
    note: "Sua psicóloga vai receber a mensagem. O horário segue o mesmo.",
    icon: "chatbubble-outline",
  },
  justify_absence: {
    title: "Justificar falta",
    label: "Justificar falta",
    success: "Justificativa enviada à psicóloga.",
    note: "Só envie se você faltou. A justificativa fica registrada na consulta e não altera a presença ou o pagamento.",
    icon: "pencil-outline",
  },
};
function VisitItem({
  v,
  zone,
  ask,
  now,
  hero = false,
}: {
  v: Visit;
  zone: string;
  ask: Props["ask"];
  now: number;
  hero?: boolean;
}) {
  const options = patientOptions(v, now);
  const time = clock(v.scheduled_start_at, zone);
  const end = clock(v.scheduled_end_at, zone);
  const mode = modes[v.location_mode];
  const label = visitLabel(v);
  const upcoming = Date.parse(v.scheduled_start_at) > now;
  const symbol: IconName =
    v.status === "canceled"
      ? "close-circle"
      : v.status === "no_show" || (v.patient_response === "declined" && options.includes("observe"))
        ? "alert-circle"
        : v.status === "completed" || v.status === "confirmed"
          ? "checkmark-circle"
          : "calendar-outline";
  const tag = (
    <span className="pt-tag">
      <Icon name={symbol} size={16} />
      {label}
    </span>
  );
  function choose(action: PatientAction) {
    const message = reply[action];
    ask({
      visit: v,
      title: message.title,
      label: message.label,
      success: message.success,
      detail: (
        <div className="pt-proposal">
          <strong>{format(v.scheduled_start_at, zone, { dateStyle: "long" })}</strong>
          <span>
            {time} – {end} · {mode} · {zoneLabel(zone)}
          </span>
          <p>{message.note}</p>
        </div>
      ),
      message: {
        label:
          action === "justify_absence"
            ? "Justificativa"
            : action === "observe"
              ? "Observação"
              : "Observação (opcional)",
        required: action === "justify_absence" || action === "observe",
      },
      path: "/v1/patient/sessions/" + v.id + "/actions",
      key: crypto.randomUUID(),
      payload: { action, expected_updated_at: v.updated_at },
    });
  }
  const actions = !!options.length && (
    <div className="pt-actions co-action-group">
      {(hero ? [...options].reverse() : options).map((action) => (
        <button
          key={action}
          className={
            action === "confirm" || (hero && options.length === 1)
              ? "co-primary"
              : action === "decline"
                ? "co-secondary"
                : "co-quiet"
          }
          onClick={() => choose(action)}
        >
          <Icon name={reply[action].icon} size={18} />
          {reply[action].label}
        </button>
      ))}
    </div>
  );
  return (
    <article
      className={hero ? "pt-hero" : "pt-visit"}
      aria-label={format(v.scheduled_start_at, zone, { dateStyle: "long" }) + " · " + time}
      data-visit={v.status}
      data-response={v.patient_response}
    >
      {hero ? (
        <div className="pt-scene">
          <small>Próxima consulta</small>
          <time dateTime={v.scheduled_start_at}>
            {time} <span>– {end}</span>
          </time>
          <p>
            {format(v.scheduled_start_at, zone, {
              weekday: "short",
              day: "numeric",
              month: "short",
            }).replaceAll(".", "")}{" "}
            · {mode}
          </p>
          {tag}
        </div>
      ) : (
        <>
          <div className="pt-row">
            <strong>{format(v.scheduled_start_at, zone, { dateStyle: "medium" })}</strong>
            {tag}
          </div>
          <div className="pt-time">
            <Icon name="time-outline" size={17} />
            {time} – {end} · {mode}
          </div>
        </>
      )}
      {hero ? <ScreenAction>{actions}</ScreenAction> : actions}
      {(v.patient_observation || v.absence_justification) && (
        <Disclosure className="pt-shared">
          <summary>
            {v.absence_justification ? "Justificativa enviada" : "Observações enviadas"}
          </summary>
          {v.patient_observation && <p>{v.patient_observation}</p>}
          {v.absence_justification && <p>{v.absence_justification}</p>}
          {v.absence_justified_at && (
            <small>
              {format(v.absence_justified_at, zone, { dateStyle: "medium", timeStyle: "short" })} ·{" "}
              {zoneLabel(zone)}
            </small>
          )}
        </Disclosure>
      )}
      {!upcoming &&
        v.status === "no_show" &&
        v.absence_justified_at &&
        !v.absence_justification && <p>Justificativa enviada</p>}
    </article>
  );
}

// Re-evaluate eligibility at the actual appointment boundary, including after sleep.
function useVisitClock(sessions: Visit[]) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      clearTimeout(timer);
      if (document.hidden) return;
      const stamp = Date.now();
      setNow(stamp);
      const next = sessions
        .flatMap((v) => [Date.parse(v.scheduled_start_at), Date.parse(v.scheduled_end_at)])
        .reduce((min, t) => (t > stamp && t < min ? t : min), Infinity);
      if (Number.isFinite(next)) timer = setTimeout(update, Math.min(2147483647, next - stamp + 1));
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [sessions]);
  return now;
}
export function Agenda({
  data,
  ask,
  focus,
  back,
  journal,
  all,
  openVisits,
}: Props & {
  journal: (mood?: number) => void;
  focus?: string;
  back: () => void;
  all: boolean;
  openVisits: () => void;
}) {
  const now = useVisitClock(data.sessions);
  const { future, history } = partition(data.sessions, now);
  const [limit, setLimit] = useState(6);
  const [previous, setPrevious] = useState(false);
  useResults(".pt-timeline", String(previous));
  const list = previous ? history : future;
  const upcoming = future.filter((v) => patientOptions(v, now).includes("confirm"));
  const item = (v: Visit, hero = false) => (
    <VisitItem key={v.id} v={v} zone={data.timezone} ask={ask} now={now} hero={hero} />
  );
  if (focus) {
    const selected = data.sessions.find((v) => v.id === focus);
    return (
      <>
        {selected ? item(selected) : <p role="status">Esta consulta já não está disponível.</p>}
        <button onClick={back}>
          <Icon name="arrow-back-outline" />
          Voltar aos avisos
        </button>
      </>
    );
  }
  if (!all)
    return (
      <>
        {future.length ? (
          item(future[0], true)
        ) : (
          <div className="pt-empty">
            <img alt="" src="/guide/cori9.png" />
            <p>Sem consultas marcadas</p>
          </div>
        )}
        <DiaryCard show={journal} />
        <button className="pt-link" onClick={openVisits}>
          <Icon name="calendar-outline" />
          <span>
            Minhas consultas
            <small>
              {upcoming.length
                ? upcoming.length === 1
                  ? "1 horário a confirmar"
                  : upcoming.length + " horários a confirmar"
                : "Datas, histórico e justificativas"}
            </small>
          </span>
          <Icon name="chevron-forward-outline" />
        </button>
        <Month visits={data.sessions} zone={data.timezone} />
      </>
    );
  return (
    <>
      <div className="pt-filter" role="group" aria-label="Período das consultas">
        {["Próximas", "Anteriores"].map((title, i) => (
          <button
            key={title}
            aria-pressed={Number(previous) === i}
            onClick={() => {
              setPrevious(i === 1);
              setLimit(6);
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <MotionLayout>
        <section key={String(previous)} className="pt-timeline">
          {list.length ? (
            list.slice(0, 6).map((v) => item(v))
          ) : (
            <p role="status">
              {previous ? "Nenhuma consulta anterior." : "Nenhuma consulta marcada."}
            </p>
          )}
          <Presence show={limit > 6} mode="expand">
            {limit > 6 && <div>{list.slice(6, limit).map((v) => item(v))}</div>}
          </Presence>
          {list.length > limit && (
            <button className="co-quiet" onClick={() => setLimit((n) => n + 6)}>
              Ver mais consultas
            </button>
          )}
        </section>
      </MotionLayout>
      <Month visits={data.sessions} zone={data.timezone} />
    </>
  );
}
