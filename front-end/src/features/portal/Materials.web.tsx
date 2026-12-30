import {
  useCallback,
  useState,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import { Info, Review } from "../office/Flow.web";
import { Icon, Failure, useResource } from "../office/ui.web";
import type { Intent } from "./Agenda.web";
import { format } from "./model";
import { request } from "./api";

type Answers = Record<string, string | number | string[]>;
interface Question {
  question_id: string;
  label: string;
  field_type: "short_text" | "long_text" | "multiple_choice" | "checkbox" | "date_time" | "scale";
  required: boolean;
  help_text: string | null;
  options: string[] | null;
  scale_min: number | null;
  scale_max: number | null;
}
interface Form {
  updated_at: string;
  id: string;
  title: string;
  subtitle: string | null;
  header: string | null;
  status: string;
  response_data: Answers | null;
  sections: {
    section_id: string;
    title: string;
    description: string | null;
    questions: Question[];
  }[];
}
interface Work {
  activities: {
    id: string;
    title: string;
    status: string;
    due_at: string;
    description: string | null;
    instructions: string | null;
  }[];
  forms: Form[];
}
const root = "/v1/patient/materials";
type Ask = (i: Intent) => void;
export type MaterialLink = { kind: "activity" | "form"; id: string; fromNotice?: boolean };
type Draft = { step: number; version: string; answers: Answers };
export type Drafts = Record<string, Draft>;
type Editor = {
  form: Form;
  ask: Ask;
  draft?: Draft;
  change: (draft?: Draft) => void;
  reload: () => void;
  leave: () => void;
  finish: () => void;
  back: string;
};
function present(v: Answers[string] | undefined) {
  return Array.isArray(v) ? v.length > 0 : v != null && String(v).trim().length > 0;
}
function display(q: Question, v: Answers[string] | undefined) {
  if (!present(v)) return "Sem resposta";
  if (Array.isArray(v)) return v.join(", ");
  if (q.field_type === "date_time" && typeof v === "string" && Number.isFinite(Date.parse(v))) {
    return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(v),
    );
  }
  return v;
}
function Questionnaire({ form, ask, draft, change, reload, leave, back, finish }: Editor) {
  const [problem, report] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const questions = form.sections.flatMap((section) =>
    section.questions.map((q) => ({ q, section })),
  );
  const step = Math.min(draft?.step ?? 0, questions.length - 1);
  const answers = draft?.answers ?? form.response_data ?? {};
  const stale = !!draft && draft.version !== form.updated_at;
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest("main")?.scrollTo(0, 0);
  }, [step]);
  if (!questions.length)
    return (
      <>
        <h1 tabIndex={-1}>Sem perguntas</h1>
        <button onClick={leave}>{back}</button>
      </>
    );
  const { q, section } = questions[step];
  const id = q.question_id;
  const value = Object.hasOwn(answers, id) ? answers[id] : "";
  const options = q.options ?? [];
  const note = [form.header, form.subtitle, section.description, q.help_text]
    .filter(Boolean)
    .join(" ");
  function update(next: Answers[string]) {
    report("");
    change({
      step,
      version: draft?.version ?? form.updated_at,
      answers: { ...answers, [id]: next },
    });
  }
  function move(to: number) {
    report("");
    change({ step: to, version: draft?.version ?? form.updated_at, answers });
  }
  function check(question: Question, required: boolean) {
    const v = answers[question.question_id];
    if (!present(v)) return required && question.required ? "Responda para continuar." : "";
    if (
      question.field_type === "scale" &&
      (!Number.isInteger(Number(v)) ||
        Number(v) < Number(question.scale_min) ||
        Number(v) > Number(question.scale_max))
    )
      return (
        "Escolha um número inteiro de " + question.scale_min + " a " + question.scale_max + "."
      );
    return "";
  }
  function review(final: boolean) {
    if (stale) return;
    for (let i = 0; i < questions.length; i++) {
      const reason = check(questions[i].q, final);
      if (reason) {
        move(i);
        report(reason);
        return;
      }
    }
    const payload = Object.fromEntries(
      questions
        .filter(({ q }) => present(answers[q.question_id]))
        .map(({ q }) => [q.question_id, answers[q.question_id]]),
    );
    if (!Object.keys(payload).length && !final) {
      report("Preencha pelo menos uma resposta para salvar.");
      return;
    }
    ask({
      title: final ? "Revisar respostas" : "Salvar rascunho?",
      detail: (
        <>
          <Review
            rows={questions
              .filter(({ q }) => final || present(answers[q.question_id]))
              .map(({ q }) => [q.label, display(q, answers[q.question_id])])}
          />
          <p>
            {final
              ? "O consultório receberá suas respostas. Depois de enviar, você não poderá alterá-las."
              : "O rascunho fica no sistema do consultório. Você pode retomá-lo em outro aparelho."}
          </p>
        </>
      ),
      label: final ? "Confirmar envio" : "Salvar agora",
      success: final ? "Formulário enviado." : "Rascunho salvo.",
      path: root + "/forms/" + form.id + "/actions",
      payload: {
        action: final ? "submit" : "partial_save",
        answers: payload,
        expected_updated_at: form.updated_at,
      },
      onConflict: reload,
      after: () => {
        change();
        reload();
        finish();
      },
    });
  }
  const answerProps = {
    "aria-labelledby": "pt-question",
    required: q.required,
    "aria-describedby": "pt-hint",
  };
  return (
    <form
      className="pt-stack pt-question"
      autoComplete="off"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (stale) return;
        const reason = check(q, true);
        if (reason) {
          report(reason);
          return;
        }
        if (!e.currentTarget.reportValidity()) return;
        if (step + 1 === questions.length) review(true);
        else move(step + 1);
      }}
    >
      <div className="pt-row">
        <span className="muted">
          Pergunta {step + 1} de {questions.length}
        </span>
        <Info label="Sobre a pergunta">
          {note ||
            "Use Voltar para conferir respostas anteriores. Salve o rascunho para continuar em outro aparelho."}
        </Info>
      </div>
      <progress value={step + 1} max={questions.length} aria-label="Progresso do formulário" />
      <h1 ref={heading} id="pt-question" tabIndex={-1}>
        {q.label}
      </h1>
      <p id="pt-hint">
        {q.field_type === "scale"
          ? "De " + q.scale_min + " a " + q.scale_max + " · "
          : q.field_type === "checkbox"
            ? "Selecione as opções · "
            : ""}
        {q.required ? "Obrigatória" : "Opcional"}
      </p>
      <div key={id}>
        {q.field_type === "checkbox" ? (
          <fieldset aria-labelledby="pt-question" aria-describedby="pt-hint">
            {options.map((option) => {
              const list = Array.isArray(value) ? value : [];
              return (
                <label key={option}>
                  <input
                    type="checkbox"
                    checked={list.includes(option)}
                    onChange={(e) =>
                      update(
                        e.target.checked ? [...list, option] : list.filter((v) => v !== option),
                      )
                    }
                  />
                  {option}
                </label>
              );
            })}
          </fieldset>
        ) : q.field_type === "multiple_choice" ? (
          <select {...answerProps} value={value} onChange={(e) => update(e.target.value)}>
            <option value="">Selecione</option>
            {options.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        ) : q.field_type === "long_text" ? (
          <textarea
            {...answerProps}
            rows={5}
            value={value}
            onChange={(e) => update(e.target.value)}
          />
        ) : (
          <input
            {...answerProps}
            type={
              q.field_type === "scale"
                ? "number"
                : q.field_type === "date_time"
                  ? "datetime-local"
                  : "text"
            }
            min={q.scale_min ?? undefined}
            max={q.scale_max ?? undefined}
            value={
              q.field_type === "date_time" && typeof value === "string" ? value.slice(0, 16) : value
            }
            onChange={(e) =>
              update(
                q.field_type === "scale" && e.target.value !== ""
                  ? Number(e.target.value)
                  : e.target.value,
              )
            }
          />
        )}
      </div>
      {stale && (
        <div className="co-error" role="alert">
          Este formulário mudou em outra sessão. Confira suas respostas antes de descartá-las.
          <button
            type="button"
            onClick={() => {
              report("");
              change();
            }}
          >
            Descartar alterações e abrir versão salva
          </button>
        </div>
      )}
      {problem && <Failure message={problem} />}
      <button type="submit" disabled={stale} className="co-primary">
        {step + 1 === questions.length ? "Revisar respostas" : "Continuar"}
        <Icon name="arrow-forward-outline" />
      </button>
      <div className="pt-row">
        <button type="button" onClick={() => (step ? move(step - 1) : leave())}>
          <Icon name="arrow-back-outline" />
          {step ? "Voltar" : back}
        </button>
        <button type="button" disabled={stale} className="co-quiet" onClick={() => review(false)}>
          <Icon name="save-outline" />
          Salvar rascunho
        </button>
      </div>
      {draft && (
        <p className="muted">Sem salvar, as respostas se perdem ao sair da conta ou recarregar.</p>
      )}
    </form>
  );
}

export function Materials({
  token,
  zone,
  ask,
  target,
  open,
  notices,
  drafts,
  setDrafts,
}: {
  token: string;
  zone: string;
  ask: Ask;
  target?: MaterialLink;
  open: (item?: MaterialLink) => void;
  notices: () => void;
  drafts: Drafts;
  setDrafts: Dispatch<SetStateAction<Drafts>>;
}) {
  const { data, retry, error } = useResource(
    useCallback(() => request<Work>(token, root), [token]),
  );
  if (!data && error) return <Failure message={error} again={retry} />;
  if (!data) return <p role="status">Buscando materiais…</p>;
  const back = target?.fromNotice ? "Voltar aos avisos" : "Voltar aos materiais";
  const leave = () => (target?.fromNotice ? notices() : open());
  const issue = error && <Failure message={error} again={retry} />;
  const form =
    target?.kind === "form" ? data.forms.find((item) => item.id === target.id) : undefined;
  if (form) {
    const change = (draft?: Draft) => {
      setDrafts((all) => {
        const next = { ...all };
        if (draft) next[form.id] = draft;
        else delete next[form.id];
        return next;
      });
    };
    return (
      <>
        {issue}
        <Questionnaire
          key={form.id}
          form={form}
          ask={ask}
          reload={retry}
          draft={drafts[form.id]}
          change={change}
          back={back}
          leave={leave}
          finish={() => open()}
        />
      </>
    );
  }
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
      {data.forms.map((f) => (
        <button key={f.id} className="pt-item" onClick={() => open({ kind: "form", id: f.id })}>
          <Icon name="document-text-outline" />
          <span>
            {f.title}
            <small>
              {drafts[f.id]
                ? "Em edição"
                : f.status === "partial_saved"
                  ? "Rascunho"
                  : "Formulário"}
            </small>
          </span>
          <Icon name="chevron-forward-outline" />
        </button>
      ))}
      {!data.activities.length && !data.forms.length && (
        <div className="pt-empty">
          <img alt="" src="/guide/cori6.png" />
          <p>Nenhum material pendente.</p>
        </div>
      )}
    </section>
  );
}
