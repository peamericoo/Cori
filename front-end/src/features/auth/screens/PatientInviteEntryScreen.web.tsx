import { useLocalSearchParams, usePathname, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useLinkCode } from "../../../shared/useLinkCode";
import { createTriageApiClient } from "../../triage/api/triageApiClient";
import type { IntakePublicView } from "../../triage/api/types";
import { StepForm, Review } from "../../office/Flow.web";
import { Failure } from "../../office/ui.web";
import "./publicIntake.css";

const api = createTriageApiClient();
const statuses = {
  approved: "Cadastro aprovado",
  rejected: "Convite encerrado",
  expired: "Convite expirado",
  submitted: "Triagem enviada",
};

export function PatientInviteEntryScreen() {
  const { token } = useLocalSearchParams<{ token?: string | string[] }>();
  const source = useLinkCode("/paciente/convite", token);
  const path = usePathname();
  return path === "/paciente/convite" ? <Invitation source={source} /> : null;
}

function Invitation({ source }: { source?: string }) {
  const router = useRouter();
  const [view, setView] = useState<IntakePublicView>();
  const [error, report] = useState("");
  const [code, setCode] = useState(source);
  const [busy, setBusy] = useState(!!source);
  const submitting = useRef(false);
  useEffect(() => {
    if (!code) return;
    let ignore = false;
    setBusy(true);
    report("");
    void api
      .getPublicIntake(code)
      .then((data) => {
        if (!ignore) setView(data);
      })
      .catch(() => {
        if (!ignore) {
          report("Não consegui abrir o convite. Confira o código e tente novamente.");
          setCode(undefined);
        }
      })
      .finally(() => {
        if (!ignore) setBusy(false);
      });
    return () => {
      ignore = true;
    };
  }, [code]);
  const exit = () => router.replace("/entrar");
  const notice = error && <Failure message={error} />;
  if (!view || !code)
    return (
      <StepForm
        key="enter"
        busy={busy}
        notice={notice}
        onClose={exit}
        steps={[
          {
            title: "Qual é o código do convite?",
            help: "Use o código enviado pelo consultório. Ele fica apenas nesta tela e não deve ser compartilhado.",
            body: (
              <label className="crinvite">
                Código do convite
                <input
                  required
                  type="password"
                  autoComplete="off"
                  name="code"
                  minLength={12}
                  maxLength={1024}
                />
              </label>
            ),
          },
        ]}
        submitLabel="Abrir convite"
        onSubmit={(e) => {
          const value = String(new FormData(e.currentTarget).get("code")).trim();
          if (value.length < 12) {
            report("Confira o código recebido.");
            return;
          }
          setCode(value);
        }}
      />
    );
  const state = view.status;
  if (state !== "pending_submission" && state !== "complement_requested")
    return (
      <StepForm
        key="result"
        steps={[
          {
            title: statuses[state],
            help: "Se tiver dúvidas, entre em contato com o consultório.",
            body: (
              <p>
                {state === "submitted"
                  ? "O consultório vai revisar sua resposta."
                  : "Fale com o consultório se precisar de ajuda."}
              </p>
            ),
          },
        ]}
        submitLabel="Voltar ao início"
        onSubmit={exit}
      />
    );
  const questions = view.requiresCustomTriage ? view.customQuestions : [];
  const value = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
  return (
    <StepForm
      key={view.intakeId}
      busy={busy}
      notice={notice}
      onClose={exit}
      steps={[
        {
          title: "Qual é seu nome completo?",
          help: "Este é seu primeiro contato com o consultório. Você pode voltar para conferir cada resposta antes de enviar.",
          body: (
            <>
              <span role="status" className="co-sr">
                Convite carregado com sucesso.
              </span>
              <div className="crinvite">
                <strong>{view.practiceName || "Convite para triagem"}</strong>
                {view.inviteMessage && <p>{view.inviteMessage}</p>}
                {view.complementRequestNote && (
                  <div className="crinvite-request">
                    <strong>Pedido de complemento</strong>
                    <p>{view.complementRequestNote}</p>
                  </div>
                )}
              </div>
              <label>
                Nome completo
                <input name="name" autoComplete="name" required minLength={3} maxLength={180} />
              </label>
            </>
          ),
          validate: (form) =>
            value(new FormData(form), "name").length < 3 ? "Escreva seu nome completo." : undefined,
        },
        {
          title: "Qual é seu e-mail?",
          help: "Use um e-mail pessoal. Para pular, deixe em branco e toque em Continuar.",
          body: (
            <label>
              E-mail opcional
              <input name="email" type="email" autoComplete="email" maxLength={255} />
            </label>
          ),
        },
        {
          title: "Qual é seu telefone?",
          help: "Se quiser, inclua o DDD. Para pular, toque em Continuar.",
          body: (
            <label>
              Telefone opcional
              <input name="phone" type="tel" autoComplete="tel" maxLength={40} />
            </label>
          ),
        },
        ...questions.map(({ questionId, prompt, required }) => ({
          title: prompt,
          help: "Responda com suas palavras. Compartilhe só o que quiser contar ao consultório.",
          validate: (form: HTMLFormElement) =>
            required && !value(new FormData(form), "answer." + questionId)
              ? "Escreva uma resposta para continuar."
              : undefined,
          body: (
            <label>
              {required ? "Sua resposta" : "Resposta opcional"}
              <textarea name={"answer." + questionId} required={required} maxLength={2000} />
            </label>
          ),
        })),
        {
          title: "Você aceita os termos de atendimento?",
          help: "Leia os termos que o consultório forneceu. Se ainda não recebeu os termos, peça uma cópia antes de seguir.",
          body: (
            <label>
              <input type="checkbox" name="terms" required />
              Li e aceito os termos de atendimento do consultório.
            </label>
          ),
        },
        {
          title: "Você concorda com o uso dos dados?",
          help: "O consultório receberá seus dados e suas respostas. Peça a política de privacidade ao consultório e leia antes de concordar.",
          body: (
            <label>
              <input type="checkbox" name="privacy" required />
              Li e aceito a política de privacidade e tratamento de dados.
            </label>
          ),
        },
        {
          title: "Confira suas respostas",
          help: "Ao enviar, o consultório recebe suas respostas para avaliar. Use Voltar se quiser alterar algo.",
          body: (data) => (
            <Review
              rows={[
                ["Nome", value(data, "name")],
                ["E-mail", value(data, "email")],
                ["Telefone", value(data, "phone")],
                ...questions.map(
                  (q) => [q.prompt, value(data, "answer." + q.questionId)] as [string, string],
                ),
                ["Termos de atendimento", data.has("terms") ? "Aceitos" : "Pendentes"],
                ["Política de privacidade", data.has("privacy") ? "Aceita" : "Pendente"],
              ]}
            />
          ),
        },
      ]}
      submitLabel="Enviar triagem"
      onSubmit={async (e) => {
        const data = new FormData(e.currentTarget);
        if (submitting.current || !data.has("terms") || !data.has("privacy")) return;
        submitting.current = true;
        setBusy(true);
        report("");
        try {
          const result = await api.submitPublicIntake(code, {
            patientFullName: value(data, "name"),
            patientEmail: value(data, "email") || undefined,
            patientPhone: value(data, "phone") || undefined,
            consentTermsAccepted: true,
            consentPrivacyAccepted: true,
            triageAnswers: questions.length
              ? Object.fromEntries(
                  questions
                    .map((q) => [q.questionId, value(data, "answer." + q.questionId)])
                    .filter(([, a]) => a),
                )
              : undefined,
          });
          setView({ ...view, status: result.status });
        } catch {
          report("Não consegui enviar a triagem. Confira os dados e tente novamente.");
        } finally {
          submitting.current = false;
          setBusy(false);
        }
      }}
    />
  );
}
