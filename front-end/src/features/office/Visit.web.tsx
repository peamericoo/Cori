import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createSessionsApiClient } from "../sessions/api/sessionsApiClient";
import type { SessionAction, SessionActionPayload, SessionAgendaItem } from "../sessions/api/types";
import { active, captions, sessionActions } from "./appointments";
import { localTime, toInstant } from "./dates";
import { Presence, usePresented } from "./Motion.web";
import { modalities, when, zoneName } from "./OfficeFields.web";
import { Timeline } from "./Timeline.web";
import { Failure, Icon, useResource, useToken } from "./ui.web";

const sessions = createSessionsApiClient();
const labels = {
  confirm: ["Confirmar", "checkmark-outline"],
  reschedule: ["Reagendar", "calendar-outline"],
  complete: ["Registrar presença", "person-outline"],
  no_show: ["Registrar falta", "person-remove-outline"],
  cancel: ["Cancelar consulta", "close-circle-outline"],
} as const;

function PatientMessage({ item }: { item: SessionAgendaItem }) {
  const token = useToken();
  const result = useResource(
    useCallback(async () => {
      const current = await sessions.getSession(token, item.id);
      return {
        observation: current.patientObservation,
        reason: current.absenceJustification,
      };
    }, [token, item.id]),
    false,
  );
  const { data, error, retry } = usePresented(result);
  if (error) return <Failure message={error} again={retry} />;
  if (!data) return <p role="status">Buscando observações…</p>;
  return (
    <div className="vs-messages">
      {data.observation && (
        <div>
          <strong>Observação do paciente</strong>
          <p>{data.observation}</p>
        </div>
      )}
      {data.reason && (
        <div>
          <strong>Justificativa de falta</strong>
          <p>{data.reason}</p>
        </div>
      )}
    </div>
  );
}

type Change = Exclude<SessionAction, "confirm">;
type Panel = { action: Change; revision?: string } | "patient" | "session" | null;
type Save = (payload: SessionActionPayload) => void;

function Update({
  item,
  action,
  duration,
  tz,
  busy,
  back,
  save,
}: {
  item: SessionAgendaItem;
  action: Change;
  duration: number;
  tz: string;
  busy: boolean;
  back: () => void;
  save: Save;
}) {
  const [start, setStart] = useState(localTime(item.scheduledStartAt, tz));
  const [end, setEnd] = useState(localTime(item.scheduledEndAt, tz));
  const [issue, warn] = useState("");
  const [text, icon] = labels[action];
  return (
    <form
      className="vs-form"
      onChange={() => warn("")}
      onSubmit={(e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const payload: SessionActionPayload = { action, expectedUpdatedAt: item.updatedAt };
        if (action === "reschedule") {
          try {
            payload.scheduledStartAt = toInstant(start, tz);
            payload.scheduledEndAt = toInstant(end, tz);
          } catch {
            return warn("Confira a data e o horário. Evite a mudança de fuso.");
          }
          if (Date.parse(payload.scheduledStartAt) <= Date.now())
            return warn("Escolha um horário futuro.");
          if (payload.scheduledEndAt <= payload.scheduledStartAt)
            return warn("O término precisa ser posterior ao início.");
          if (
            start === localTime(item.scheduledStartAt, tz) &&
            end === localTime(item.scheduledEndAt, tz)
          )
            return warn("Escolha um novo horário.");
        }
        if (action === "cancel") {
          payload.reason = fields.get("reason")?.toString().trim();
          if (!payload.reason) return warn("Inclua um motivo administrativo.");
        }
        save(payload);
      }}
    >
      {action === "reschedule" ? (
        <>
          <label>
            Início
            <input
              type="datetime-local"
              name="start"
              required
              value={start}
              onChange={(e) => {
                const next = e.target.value;
                setStart(next);
                try {
                  setEnd(
                    localTime(new Date(Date.parse(toInstant(next, tz)) + duration * 60000), tz),
                  );
                } catch {
                  /* Intermediate value while typing. */
                }
              }}
            />
          </label>
          <label>
            Término
            <input
              type="datetime-local"
              name="end"
              required
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
        </>
      ) : action === "cancel" ? (
        <>
          <label>
            Motivo administrativo
            <textarea
              name="reason"
              rows={3}
              maxLength={500}
              required
              placeholder="Sem informações clínicas"
            />
          </label>
          <p>O cancelamento libera o horário na agenda.</p>
        </>
      ) : (
        <p>Este registro encerra a consulta.</p>
      )}
      <Presence mode="expand" show={!!issue}>
        <div role="alert" className="co-error">
          {issue}
        </div>
      </Presence>
      <div className="vs-commands co-action-group">
        <button type="button" disabled={busy} onClick={back}>
          Voltar
        </button>
        <button
          type="submit"
          aria-busy={busy}
          disabled={busy}
          className={action === "cancel" || action === "no_show" ? "co-danger" : "co-primary"}
        >
          <Icon name={icon} />
          {text}
        </button>
      </div>
    </form>
  );
}

export function Visit({
  item,
  tz,
  duration,
  busy,
  save,
  clear,
}: {
  item: SessionAgendaItem;
  tz: string;
  duration: number;
  busy: boolean;
  save: Save;
  clear: () => void;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const body = useRef<HTMLDivElement>(null);
  const declined = item.patientResponse === "declined";
  const history = panel === "patient" || panel === "session";
  const editing = panel && typeof panel === "object" ? panel : null;
  const actions = sessionActions(item, Date.now());
  const stale =
    editing && (editing.revision !== item.updatedAt || !actions.includes(editing.action));
  const start = localTime(item.scheduledStartAt, tz);
  const end = localTime(item.scheduledEndAt, tz);
  const openedBy = useRef<string | null>(null);
  const change = (next: Panel) => {
    if (next) openedBy.current = typeof next === "string" ? next : next.action;
    if (body.current && (next === "patient" || next === "session")) {
      // A short loading label must not collapse the sheet while the request runs.
      body.current.style.setProperty(
        "--vs-slot",
        body.current.getBoundingClientRect().height + "px",
      );
    }
    clear();
    setPanel(next);
  };
  useLayoutEffect(() => {
    if (panel) {
      body.current?.focus({ preventScroll: true });
    } else if (openedBy.current) {
      const trigger = body.current?.querySelector<HTMLElement>(
        `[data-action="${openedBy.current}"]`,
      );
      (trigger ?? body.current)?.focus({ preventScroll: true });
    }
  }, [panel]);

  return (
    <div className="vs-content">
      <div className="vs-context">
        <strong>
          {when(start)} – {end.slice(11)}
        </strong>
        <p>
          {modalities[item.locationMode]} · {zoneName(tz)} · {captions[item.status]}
        </p>
        {declined && (
          <p className="vs-declined">
            Paciente recusou.{active(item) && " O horário continua reservado."}
          </p>
        )}
      </div>
      {!history && (item.hasPatientObservation || item.absenceJustifiedAt) && (
        <PatientMessage key={item.updatedAt} item={item} />
      )}
      <div ref={body} className="vs-switch" tabIndex={-1}>
        <Presence show={!panel} mode="swap" initial={false}>
          {!panel && (
            <div>
              {!!actions.length && (
                <div className="vs-actions co-action-group">
                  {actions.map((action) => {
                    const [text, icon] = labels[action];
                    return (
                      <button
                        key={action}
                        data-action={action}
                        className={
                          action === "confirm"
                            ? "co-confirm"
                            : action === "cancel"
                              ? "danger"
                              : action === "reschedule" && declined
                                ? "co-primary"
                                : ""
                        }
                        disabled={busy}
                        aria-busy={busy && action === "confirm"}
                        onClick={() =>
                          action === "confirm"
                            ? save({ action, expectedUpdatedAt: item.updatedAt })
                            : change({ action, revision: item.updatedAt })
                        }
                      >
                        <Icon name={icon} size={18} />
                        {text}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="vs-history">
                <button data-action="session" disabled={busy} onClick={() => change("session")}>
                  <Icon name="time-outline" /> Histórico da consulta{" "}
                  <Icon name="chevron-forward-outline" size={16} />
                </button>
                <button data-action="patient" disabled={busy} onClick={() => change("patient")}>
                  <Icon name="person-outline" /> Histórico do paciente{" "}
                  <Icon name="chevron-forward-outline" size={16} />
                </button>
              </div>
            </div>
          )}
        </Presence>
        <Presence show={!!editing} mode="swap" initial={false}>
          {editing && (
            <div>
              {stale && !busy ? (
                <div>
                  <p role="alert">A consulta mudou. Confira os dados atualizados.</p>
                  <button onClick={() => change(null)}>Voltar</button>
                </div>
              ) : (
                <Update
                  key={editing.action}
                  action={editing.action}
                  duration={duration}
                  busy={busy}
                  item={item}
                  tz={tz}
                  save={save}
                  back={() => change(null)}
                />
              )}
            </div>
          )}
        </Presence>
        <Presence show={history} mode="swap" initial={false}>
          {history && (
            <div className="vs-timeline">
              <button
                className="co-quiet"
                aria-label="Voltar à consulta"
                onClick={() => change(null)}
              >
                <Icon name="arrow-back-outline" />{" "}
                <span>
                  {panel === "patient" ? "Histórico do paciente" : "Histórico da consulta"}
                </span>
              </button>
              <Timeline
                key={panel === "patient" ? "patient" : "session"}
                scope={panel === "patient" ? { patientId: item.patientId } : { sessionId: item.id }}
                tz={tz}
              />
            </div>
          )}
        </Presence>
      </div>
    </div>
  );
}
