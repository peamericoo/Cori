import { useCallback, useId, useState } from "react";
import { createPatientsApiClient } from "../patients/api/patientsApiClient";
import { createSessionsApiClient } from "../sessions/api/sessionsApiClient";
import { dateLabel } from "./dates";
import { historyEntry, type HistoryEntry } from "./history";
import { Presence, usePresented } from "./Motion.web";
import { Icon, Failure, useResource, useToken } from "./ui.web";
import "./timeline.css";

const patients = createPatientsApiClient();
const sessions = createSessionsApiClient();
const pageSize = 20;

function Row({ entry }: { entry: HistoryEntry }) {
  const [expanded, toggle] = useState(false);
  const id = useId();
  return (
    <div className="ht-row" data-tone={entry.tone}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => toggle(!expanded)}
      >
        <Icon name={entry.icon} active={expanded} size={19} />
        <strong>{entry.title}</strong>
        <time dateTime={entry.createdAt}>{entry.time}</time>
        <Icon name="chevron-down-outline" size={16} />
      </button>
      <div id={id}>
        <Presence show={expanded} mode="expand">
          {expanded && (
            <div className="ht-detail">
              <p>Registro por {entry.actor.toLocaleLowerCase("pt-BR")}</p>
              {entry.detail.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}
        </Presence>
      </div>
    </div>
  );
}

type Scope = { patientId: string } | { sessionId: string };

// Revalidate the head on notifications. A changed boundary replaces the tail
// so a new event never causes a duplicate or a gap at the page break.
export function Timeline({
  scope,
  tz,
  offset = 0,
  previousDay,
}: {
  scope: Scope;
  tz: string;
  offset?: number;
  previousDay?: string;
}) {
  const patient = "patientId" in scope;
  const id = patient ? scope.patientId : scope.sessionId;
  const token = useToken();
  const [more, reveal] = useState(false);
  const result = useResource(
    useCallback(async () => {
      const rows = patient
        ? await patients.listTimelineEvents(token, id, pageSize + 1, offset)
        : await sessions.listSessionTimelineEvents(token, id, 500);
      const visible = patient ? rows.slice(0, pageSize) : rows;
      return {
        events: visible.map((row) => historyEntry(row, tz)).filter((event) => event !== null),
        next: patient ? rows[pageSize]?.id : undefined,
      };
    }, [id, patient, token, tz, offset]),
    offset === 0,
  );

  const { data, error, retry } = usePresented(result);
  if (error) return <Failure message={error} again={retry} />;
  if (!data)
    return (
      <p className="ht-loading" role="status">
        Buscando histórico…
      </p>
    );
  const { events, next } = data;
  if (!events.length && !next)
    return (
      <p className="ht-empty" role="status">
        {offset ? "Fim do histórico." : "Nenhum registro administrativo."}
      </p>
    );
  return (
    <section
      className="ht-feed"
      aria-label={patient ? "Histórico do paciente" : "Histórico da consulta"}
    >
      {events.map((entry, index) => (
        <div key={entry.id}>
          {(events[index - 1]?.day ?? previousDay) !== entry.day && (
            <h3>{dateLabel(entry.day, { day: "numeric", month: "long", year: "numeric" })}</h3>
          )}
          <Row entry={entry} />
        </div>
      ))}
      {next &&
        (more ? (
          <Timeline
            key={next}
            scope={scope}
            tz={tz}
            offset={offset + pageSize}
            previousDay={events.at(-1)?.day ?? previousDay}
          />
        ) : (
          <button className="ht-more" type="button" onClick={() => reveal(true)}>
            <Icon name="chevron-down-outline" size={17} /> Ver registros anteriores
          </button>
        ))}
    </section>
  );
}
