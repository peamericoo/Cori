import { useCallback, useState } from "react";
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
function Questionnaire({ form, ask, reload }: { form: Form; ask: Ask; reload: () => void }) {
  const [draft, edit] = useState<{ version: string; answers: Answers }>();
  const answers = draft?.answers ?? form.response_data ?? {};
  const stale = !!draft && draft.version !== form.updated_at;
  const [problem, report] = useState("");
  function field(q: Question) {
    const id = q.question_id,
      value = Object.hasOwn(answers, id) ? answers[id] : "";
    const label = q.label + (q.required ? " *" : "");
    const update = (v: Answers[string]) => {
      report("");
      edit({ version: draft?.version ?? form.updated_at, answers: { ...answers, [id]: v } });
    };
    if (q.field_type === "checkbox")
      return (
        <fieldset key={id}>
          <legend>{label}</legend>
          {q.help_text && <p>{q.help_text}</p>}
          {q.options?.map((option) => {
            const list = Array.isArray(value) ? value : [];
            return (
              <label key={option}>
                <input
                  type="checkbox"
                  checked={list.includes(option)}
                  onChange={(e) =>
                    update(e.target.checked ? [...list, option] : list.filter((v) => v !== option))
                  }
                />
                {option}
              </label>
            );
          })}
        </fieldset>
      );
    return (
      <label key={id}>
        {label}
        {q.help_text && <span className="muted">{q.help_text}</span>}
        {q.field_type === "long_text" ? (
          <textarea
            rows={4}
            required={q.required}
            value={value}
            onChange={(e) => update(e.target.value)}
          />
        ) : q.field_type === "multiple_choice" ? (
          <select required={q.required} value={value} onChange={(e) => update(e.target.value)}>
            <option value="">Selecione</option>
            {q.options?.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        ) : (
          <input
            type={
              q.field_type === "scale"
                ? "number"
                : q.field_type === "date_time"
                  ? "datetime-local"
                  : "text"
            }
            required={q.required}
            min={q.scale_min ?? undefined}
            max={q.scale_max ?? undefined}
            value={value}
            onChange={(e) =>
              update(
                q.field_type === "scale" && e.target.value !== ""
                  ? Number(e.target.value)
                  : e.target.value,
              )
            }
          />
        )}
        {q.field_type === "scale" && (
          <span className="muted">
            De {q.scale_min} a {q.scale_max}
          </span>
        )}
      </label>
    );
  }
  function send(final: boolean) {
    if (stale) return;
    const payload = Object.fromEntries(
      Object.entries(answers).filter(
        ([, value]) => typeof value === "number" || String(value).trim().length,
      ),
    );
    if (
      final &&
      form.sections.some((s) =>
        s.questions.some((q) => q.required && !Object.hasOwn(payload, q.question_id)),
      )
    ) {
      report("Responda todos os itens marcados com asterisco.");
      return;
    }
    if (!Object.keys(payload).length && !final) {
      report("Preencha uma resposta antes de salvar.");
      return;
    }
    ask({
      title: final ? "Enviar respostas?" : "Salvar rascunho?",
      detail: final
        ? "Ao enviar, o consultório recebe suas respostas. Você não poderá editá-las depois."
        : "As respostas serão salvas no sistema do consultório. Você pode continuar em outro aparelho.",
      label: final ? "Confirmar envio" : "Salvar agora",
      success: final ? "Formulário enviado." : "Rascunho salvo.",
      path: root + "/forms/" + form.id + "/actions",
      payload: {
        action: final ? "submit" : "partial_save",
        answers: payload,
        expected_updated_at: form.updated_at,
      },
      after: () => {
        edit(undefined);
        reload();
      },
    });
  }
  return (
    <details>
      <summary>
        {form.title}
        {form.status === "partial_saved" ? " · Rascunho" : ""}
      </summary>
      <form
        autoComplete="off"
        className="pt-stack"
        onSubmit={(e) => {
          e.preventDefault();
          send(true);
        }}
      >
        {form.subtitle && <p>{form.subtitle}</p>}
        {form.header && <p>{form.header}</p>}
        <p>* Resposta obrigatória. Salve o rascunho antes de sair desta tela.</p>
        {form.sections.map((s) => (
          <section className="pt-stack" key={s.section_id}>
            <h3>{s.title}</h3>
            {s.description && <p>{s.description}</p>}
            {s.questions.map(field)}
          </section>
        ))}
        {stale && (
          <div className="co-error" role="alert">
            Este formulário mudou em outra sessão. Confira suas respostas antes de descartá-las.
            <button type="button" onClick={() => edit(undefined)}>
              Descartar alterações e abrir versão salva
            </button>
          </div>
        )}
        {problem && <Failure message={problem} />}
        <button type="button" disabled={stale} onClick={() => send(false)}>
          <Icon name="save-outline" />
          Salvar rascunho
        </button>
        <button className="co-primary" disabled={stale}>
          <Icon name="send-outline" />
          Enviar respostas
        </button>
      </form>
    </details>
  );
}
export function Materials({ token, zone, ask }: { token: string; zone: string; ask: Ask }) {
  const { data, retry, error } = useResource(
    useCallback(() => request<Work>(token, root), [token]),
  );
  if (!data && error) return <Failure message={error} again={retry} />;
  if (!data) return <p role="status">Buscando materiais…</p>;
  const labels: Record<string, string> = {
    paused: "Em pausa",
    assigned: "Nova",
    opened: "Aberta",
    overdue: "Prazo encerrado",
    in_progress: "Em andamento",
  };
  return (
    <div className="pt-stack">
      {error && <Failure message={error} again={retry} />}
      <h2>Atividades</h2>
      {!data.activities.length && <p>Não há atividades pendentes.</p>}
      {data.activities.map((a) => {
        const running = a.status === "in_progress";
        function action(kind: string, label: string) {
          ask({
            title: label + "?",
            label: "Sim, " + label.toLowerCase(),
            detail: a.title,
            success: kind === "complete" ? "Atividade concluída." : "Atividade atualizada.",
            path: root + "/activities/" + a.id + "/actions",
            payload: { action: kind },
            after: retry,
          });
        }
        return (
          <details key={a.id}>
            <summary>{a.title}</summary>
            <div className="pt-stack">
              <p>
                {labels[a.status]} ·{" "}
                {format(a.due_at, zone, { dateStyle: "medium", timeStyle: "short" })}
              </p>
              {a.description && <p>{a.description}</p>}
              {a.instructions && <p>{a.instructions}</p>}
              <button
                onClick={() =>
                  action(
                    running ? "pause" : "start",
                    running ? "Pausar atividade" : "Iniciar atividade",
                  )
                }
              >
                <Icon name={running ? "pause-outline" : "play-outline"} />
                {running ? "Pausar" : "Iniciar"} atividade
              </button>
              <button
                className="co-primary"
                onClick={() => action("complete", "Concluir atividade")}
              >
                <Icon name="checkmark-outline" />
                Concluir atividade
              </button>
            </div>
          </details>
        );
      })}
      <h2>Formulários</h2>
      {!data.forms.length && <p>Não há formulários pendentes.</p>}
      {data.forms.map((f) => (
        <Questionnaire key={f.id} form={f} ask={ask} reload={retry} />
      ))}
    </div>
  );
}
