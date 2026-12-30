import { useCallback } from "react";
import { Info } from "../office/Flow.web";
import { Icon, Failure, useResource } from "../office/ui.web";
import type { Intent } from "./Agenda.web";
import { format } from "./model";
import { request } from "./api";

interface Work {
  activities: {
    id: string;
    title: string;
    status: string;
    due_at: string;
    description: string | null;
    instructions: string | null;
  }[];
}
const root = "/v1/patient/materials";
type Ask = (i: Intent) => void;
export type MaterialLink = { kind: "activity"; id: string; fromNotice?: boolean };
export function Materials({
  token,
  zone,
  ask,
  target,
  open,
  notices,
}: {
  token: string;
  zone: string;
  ask: Ask;
  target?: MaterialLink;
  open: (item?: MaterialLink) => void;
  notices: () => void;
}) {
  const { data, retry, error } = useResource(
    useCallback(
      async () => ({ activities: (await request<Work>(token, root)).activities }),
      [token],
    ),
    true,
    "materials",
  );
  if (!data && error) return <Failure message={error} again={retry} />;
  if (!data) return <p role="status">Buscando materiais…</p>;
  const back = target?.fromNotice ? "Voltar aos avisos" : "Voltar aos materiais";
  const leave = () => (target?.fromNotice ? notices() : open());
  const issue = error && <Failure message={error} again={retry} />;
  const activity =
    target?.kind === "activity" ? data.activities.find((item) => item.id === target.id) : undefined;
  if (activity) {
    const running = activity.status === "in_progress";
    const label = running
      ? "Pausar atividade"
      : activity.status === "paused"
        ? "Retomar atividade"
        : "Iniciar atividade";
    const action = (kind: string, text: string) => {
      ask({
        title: text + "?",
        label: "Sim, " + text.toLowerCase(),
        detail: activity.title,
        success: kind === "complete" ? "Atividade concluída." : "Atividade atualizada.",
        path: root + "/activities/" + activity.id + "/actions",
        payload: { action: kind },
        after: () => {
          retry();
          if (kind === "complete") open();
        },
        onConflict: retry,
      });
    };
    return (
      <section className="pt-stack">
        {issue}
        <div className="pt-row pt-heading">
          <h1 tabIndex={-1}>{activity.title}</h1>
          {activity.description && <Info label="Sobre a atividade">{activity.description}</Info>}
        </div>
        <p>Prazo · {format(activity.due_at, zone, { dateStyle: "medium", timeStyle: "short" })}</p>
        {activity.instructions && <p className="pt-instructions">{activity.instructions}</p>}
        <button
          className={running ? "" : "co-primary"}
          onClick={() => action(running ? "pause" : "start", label)}
        >
          <Icon name={running ? "pause-outline" : "play-outline"} />
          {label}
        </button>
        <button
          className={running ? "co-primary" : ""}
          onClick={() => action("complete", "Concluir atividade")}
        >
          <Icon name="checkmark-outline" />
          Concluir atividade
        </button>
        <button className="co-quiet" onClick={leave}>
          <Icon name="arrow-back-outline" />
          {back}
        </button>
      </section>
    );
  }
  if (target)
    return (
      <section className="pt-stack">
        {issue}
        <h1 tabIndex={-1}>Material encerrado</h1>
        <p>Este item já não aparece nas suas pendências.</p>
        <button onClick={leave}>{back}</button>
      </section>
    );
  return (
    <section className="pt-list">
      <h1 tabIndex={-1}>Materiais</h1>
      {issue}
      {data.activities.map((a) => (
        <button key={a.id} className="pt-item" onClick={() => open({ kind: "activity", id: a.id })}>
          <Icon name="leaf-outline" />
          <span>
            {a.title}
            <small>
              {a.status === "in_progress"
                ? "Em andamento"
                : a.status === "paused"
                  ? "Em pausa"
                  : a.status === "overdue"
                    ? "Prazo encerrado"
                    : "Atividade"}
            </small>
          </span>
          <Icon name="chevron-forward-outline" />
        </button>
      ))}
      {!data.activities.length && (
        <div className="pt-empty">
          <img alt="" src="/guide/cori6.png" />
          <p>Nenhum material pendente.</p>
        </div>
      )}
    </section>
  );
}
