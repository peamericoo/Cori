import { useState } from "react";
import { Text, View } from "react-native";
import { Button, Field, Flow, Page, People, Summary, ui } from "../../../shared/ui/ClassicFlow";
import type { PatientListItem } from "../../patients/api/types";
import type { ClinicalFormCreatePayload, FormFieldType, FormQuestionPayload } from "../api/types";

export const fieldLabels: Record<FormFieldType, string> = {
  short_text: "Texto curto",
  long_text: "Texto longo",
  multiple_choice: "Uma opção",
  checkbox: "Várias opções",
  scale: "Escala",
  date_time: "Data e hora",
};
const steps = {
  patient: ["Para quem é o formulário?", "Escolha a pessoa que poderá receber as perguntas."],
  title: ["Qual é o título?", "Se precisar, acrescente orientações antes da primeira pergunta."],
  subtitle: ["Quer incluir um subtítulo?", "O subtítulo aparece abaixo do título."],
  header: ["Quais são as orientações?", "Explique como responder em poucas palavras."],
  section: ["Como se chama a seção?", "Use um nome para o grupo de perguntas."],
  description: ["Quer descrever a seção?", "Acrescente uma introdução curta ou deixe em branco."],
  question: [
    "Qual é a pergunta?",
    "Escreva uma pergunta por vez. Você pode criar outras na revisão.",
  ],
  type: ["Como responder?", "Escolha o formato da resposta."],
  options: ["Quais são as opções?", "Separe as opções por vírgula. Use até 20 opções diferentes."],
  range: [
    "Quais são os limites da escala?",
    "Use dois números inteiros. O segundo precisa ser maior.",
  ],
  required: [
    "A resposta é obrigatória?",
    "Se for opcional, a pessoa pode deixar esta pergunta em branco.",
  ],
  review: ["Revise o formulário", "O rascunho fica no consultório. Você decide quando enviar."],
} as const;
type Step = keyof typeof steps;
type Question = {
  label: string;
  type: FormFieldType;
  options: string;
  min: string;
  max: string;
  required: boolean;
};
const empty = (): Question => ({
  label: "",
  type: "short_text",
  options: "",
  min: "1",
  max: "5",
  required: true,
});

function prepare(q: Question, index: number): FormQuestionPayload {
  const payload: FormQuestionPayload = {
    questionId: "q_" + (index + 1),
    label: q.label.trim(),
    fieldType: q.type,
    required: q.required,
  };
  if (q.type === "multiple_choice" || q.type === "checkbox")
    payload.options = q.options
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  if (q.type === "scale") {
    payload.scaleMin = Number(q.min);
    payload.scaleMax = Number(q.max);
  }
  return payload;
}

export function PsychologistFormBuilder({
  patients,
  save,
  close,
  busy,
  failure,
  clearFailure,
}: {
  patients: PatientListItem[];
  save: (payload: ClinicalFormCreatePayload) => void;
  close: () => void;
  busy: boolean;
  failure: string | null;
  clearFailure: () => void;
}) {
  const [step, setStep] = useState<Step>("patient");
  const [patientId, choose] = useState("");
  const [title, setTitle] = useState("");
  const [details, showDetails] = useState(false);
  const [subtitle, setSubtitle] = useState("");
  const [header, setHeader] = useState("");
  const [section, setSection] = useState("Seção principal");
  const [description, setDescription] = useState("");
  const [questions, setQuestions] = useState<Question[]>([empty()]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const q = questions[index];
  const update = (patch: Partial<Question>) =>
    setQuestions((list) => list.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const patient = patients.find((item) => item.id === patientId);
  const path: Step[] = ["patient", "title"];
  if (details) path.push("subtitle", "header", "section", "description");
  path.push("question", "type");
  if (q.type === "multiple_choice" || q.type === "checkbox") path.push("options");
  if (q.type === "scale") path.push("range");
  path.push("required", "review");
  const position = path.indexOf(step);
  const go = (to: Step) => {
    clearFailure();
    setError(null);
    setStep(to);
  };
  const validate = () => {
    if (step === "patient" && !patient) return "Selecione um paciente.";
    if (step === "title" && title.trim().length < 3) return "Use ao menos 3 caracteres no título.";
    if (step === "section" && section.trim().length < 2)
      return "Use ao menos 2 caracteres no nome da seção.";
    if (step === "question" && q.label.trim().length < 3)
      return "Use ao menos 3 caracteres na pergunta.";
    if (step === "options") {
      const values = prepare(q, index).options ?? [];
      if (!values.length || values.length > 20 || new Set(values).size !== values.length)
        return "Informe de 1 a 20 opções sem repetir.";
    }
    if (
      step === "range" &&
      (![q.min, q.max].every((n) => /^-?\d+$/.test(n.trim()) && Number.isSafeInteger(Number(n))) ||
        Number(q.max) <= Number(q.min))
    )
      return "Informe dois números inteiros em ordem crescente.";
    return null;
  };
  const next = () => {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    if (step !== "review") {
      go(path[position + 1]);
      return;
    }
    if (!patient) {
      go("patient");
      return;
    }
    const invalid = questions.findIndex((item, i) => {
      const payload = prepare(item, i);
      return (
        item.label.trim().length < 3 ||
        (payload.options &&
          (!payload.options.length ||
            payload.options.length > 20 ||
            new Set(payload.options).size !== payload.options.length)) ||
        (item.type === "scale" &&
          (![item.min, item.max].every(
            (n) => /^-?\d+$/.test(n.trim()) && Number.isSafeInteger(Number(n)),
          ) ||
            Number(item.max) <= Number(item.min)))
      );
    });
    if (invalid >= 0) {
      edit(invalid);
      setError("Complete esta pergunta para salvar o formulário.");
      return;
    }
    save({
      patientId,
      title: title.trim(),
      subtitle: subtitle.trim() || undefined,
      header: header.trim() || undefined,
      sections: [
        {
          sectionId: "s_main",
          title: section.trim(),
          description: description.trim() || undefined,
          questions: questions.map(prepare),
        },
      ],
    });
  };
  const edit = (i: number) => {
    setIndex(i);
    go("question");
  };
  const back = () => {
    if (step === "question" && index > 0) {
      setIndex(index - 1);
      go("required");
      return;
    }
    go(path[position - 1]);
  };
  const more = () => {
    setQuestions([...questions, empty()]);
    edit(questions.length);
  };
  const remove = (i: number) => {
    const remaining = questions.filter((_, j) => j !== i);
    setQuestions(remaining);
    setIndex(remaining.length - 1);
    go("review");
  };
  const config = steps[step];
  return (
    <Page step={step + index}>
      <Flow
        id="forms"
        title={config[0]}
        help={config[1]}
        step={position + 1}
        total={path.length}
        dirty={!!patientId || !!title}
        busy={busy}
        close={close}
        back={position ? back : undefined}
        next={next}
        nextLabel={
          step === "review" ? "Salvar rascunho" : step === "required" ? "Revisar" : "Continuar"
        }
        nextID={
          step === "review"
            ? "forms-create"
            : step === "required"
              ? "forms-add-question"
              : undefined
        }
        error={error ?? failure}
      >
        {step === "patient" ? (
          <People patients={patients} prefix="forms-patient" selected={patientId} choose={choose} />
        ) : null}
        {step === "title" ? (
          <>
            <Field
              label="Título"
              value={title}
              onChangeText={setTitle}
              maxLength={180}
              testID="forms-title"
              placeholder="Como foi sua semana?"
            />
            {!details ? (
              <Button
                label="Incluir orientações"
                onPress={() => {
                  showDetails(true);
                  if (title.trim().length >= 3) go("subtitle");
                }}
              />
            ) : null}
          </>
        ) : null}
        {step === "subtitle" ? (
          <Field
            label="Subtítulo (opcional)"
            value={subtitle}
            onChangeText={setSubtitle}
            maxLength={300}
          />
        ) : null}
        {step === "header" ? (
          <Field
            label="Orientações (opcional)"
            value={header}
            onChangeText={setHeader}
            maxLength={1500}
            multiline
          />
        ) : null}
        {step === "section" ? (
          <Field label="Nome da seção" value={section} onChangeText={setSection} maxLength={180} />
        ) : null}
        {step === "description" ? (
          <Field
            label="Descrição (opcional)"
            value={description}
            onChangeText={setDescription}
            maxLength={600}
            multiline
          />
        ) : null}
        {step === "question" ? (
          <>
            <Field
              label={"Pergunta " + (index + 1)}
              value={q.label}
              onChangeText={(label) => update({ label })}
              maxLength={240}
              multiline
              testID="forms-question-label"
            />
            {questions.length > 1 ? (
              <Button label="Remover esta pergunta" onPress={() => remove(index)} />
            ) : null}
          </>
        ) : null}
        {step === "type" ? (
          <View style={ui.row}>
            {(Object.keys(fieldLabels) as FormFieldType[]).map((type) => (
              <Button
                key={type}
                testID={"forms-type-" + type}
                selected={q.type === type}
                label={fieldLabels[type]}
                onPress={() => update({ type })}
              />
            ))}
          </View>
        ) : null}
        {step === "options" ? (
          <Field
            label="Opções"
            value={q.options}
            onChangeText={(options) => update({ options })}
            testID="forms-options"
            placeholder="Manhã, tarde, noite"
            multiline
          />
        ) : null}
        {step === "range" ? (
          <>
            <Field
              label="Mínimo"
              testID="forms-min"
              keyboardType="numeric"
              value={q.min}
              onChangeText={(min) => update({ min })}
            />
            <Field
              label="Máximo"
              testID="forms-max"
              keyboardType="numeric"
              value={q.max}
              onChangeText={(max) => update({ max })}
            />
          </>
        ) : null}
        {step === "required" ? (
          <>
            <Button
              label="Sim, obrigatória"
              selected={q.required}
              onPress={() => update({ required: true })}
            />
            <Button
              label="Não, opcional"
              selected={!q.required}
              onPress={() => update({ required: false })}
            />
          </>
        ) : null}
        {step === "review" ? (
          <>
            <Summary label="Paciente" value={patient?.fullName} edit={() => go("patient")} />
            <Summary label="Título" value={title.trim()} edit={() => go("title")} />
            {details ? (
              <Summary
                label="Introdução e seção"
                value={[subtitle, header, section, description].filter(Boolean).join("\n")}
                edit={() => go("subtitle")}
              />
            ) : null}
            {questions.map((item, i) => {
              const payload = prepare(item, i);
              return (
                <View key={i} style={ui.group}>
                  <Summary
                    label={"Pergunta " + (i + 1)}
                    value={item.label.trim()}
                    edit={() => edit(i)}
                  />
                  <Text style={ui.meta}>
                    {fieldLabels[item.type]} · {item.required ? "Obrigatória" : "Opcional"}
                  </Text>
                  {payload.options ? (
                    <Text style={ui.text}>{payload.options.join(" · ")}</Text>
                  ) : null}
                  {item.type === "scale" ? (
                    <Text style={ui.text}>
                      {item.min} a {item.max}
                    </Text>
                  ) : null}
                </View>
              );
            })}
            {questions.length < 60 ? (
              <Button
                label="Adicionar pergunta"
                testID="forms-more"
                onPress={more}
                disabled={busy}
              />
            ) : null}
          </>
        ) : null}
      </Flow>
    </Page>
  );
}
