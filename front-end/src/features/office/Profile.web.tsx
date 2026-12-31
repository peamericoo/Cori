import { ScreenAction } from "./ActionDock.web";
import { Landscape } from "./Landscape.web";
import { useCallback, useState } from "react";
import { authStore } from "../auth/store/authStore";
import { createPracticeProfileApiClient } from "../practice-profile/api/practiceProfileApiClient";
import {
  createInitialPracticeProfileDraft,
  draftFromPracticeProfile,
  toPracticeProfileUpsertPayload,
  type PracticeProfileDraft,
} from "../practice-profile/domain/onboardingDraft";
import { Failure, Icon, useResource, useToken, useSubmit } from "./ui.web";
import { StepForm, Review, Info } from "./Flow.web";
import { brl, Modality, modalities } from "./OfficeFields.web";
const api = createPracticeProfileApiClient();

export function Profile({ first = false }: { first?: boolean }) {
  const token = useToken();
  const { data, error, retry } = useResource(
    useCallback(
      async () =>
        first
          ? {
              ...createInitialPracticeProfileDraft(),
              notificationEmailEnabled: false,
              notificationWhatsappEnabled: false,
              notificationPushEnabled: false,
            }
          : draftFromPracticeProfile(await api.get(token)),
      [first, token],
    ),
    false,
  );
  if (error) return <Failure message={error} again={retry} />;
  if (!data) return <p role="status">Carregando consultório…</p>;
  return <ProfileEditor initial={data} first={first} token={token} />;
}

const preferences = [
  ["notificationEmailEnabled", "E-mail"],
  ["notificationWhatsappEnabled", "WhatsApp"],
  ["notificationPushEnabled", "Push"],
] as const;

function Summary({ draft }: { draft: PracticeProfileDraft }) {
  const modes = preferences.filter(([key]) => draft[key]).map(([, text]) => text);
  return (
    <Review
      rows={[
        ["Consultório", draft.practiceName.trim()],
        ["Abordagem", draft.clinicalApproach.trim()],
        ["Modalidade", modalities[draft.serviceModality]],
        [
          "Endereço",
          draft.serviceModality === "online"
            ? "Sem atendimento presencial"
            : draft.inPersonAddress.trim(),
        ],
        ["Consulta", brl.format(Number(draft.sessionPriceReais.replace(",", ".")))],
        ["Cancelamento tardio", "Menos de " + draft.lateCancellationWindowHours + " h"],
        ["Taxa de cancelamento", draft.lateCancellationFeePercent + "%"],
        ["Taxa de falta", draft.noShowFeePercent + "%"],
        [
          "Lembretes",
          draft.sessionReminderHoursBefore
            .split(",")
            .map((hour) => hour.trim() + " h")
            .join(", ") + " antes",
        ],
        ["Canais", modes.join(", ") || "Desativados"],
        [
          "Triagem",
          draft.defaultTriageMode === "custom" ? draft.defaultTriageMessage.trim() : "Padrão",
        ],
      ]}
    />
  );
}

function ProfileEditor({
  initial,
  first,
  token,
}: {
  initial: PracticeProfileDraft;
  first: boolean;
  token: string;
}) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [editing, edit] = useState(first);
  const [issue, warn] = useState("");
  const { notice, run, busy, reset } = useSubmit();
  function field(key: keyof PracticeProfileDraft) {
    return {
      name: key,
      value: String(draft[key]),
      onChange: (e: { target: { value: string } }) => {
        warn("");
        setDraft({ ...draft, [key]: e.target.value });
      },
    };
  }
  const summary = !first && (
    <section className="co-config">
      <header className="co-vista">
        <Landscape scene="practice" />
        <h1>Consultório</h1>
      </header>
      <ScreenAction>
        <button
          className="co-primary"
          onClick={() => {
            reset();
            warn("");
            setDraft(saved);
            edit(true);
          }}
        >
          <Icon name="pencil-outline" />
          Editar consultório
        </button>
      </ScreenAction>
      {!editing && notice}
      <div className="co-sheet">
        <Summary draft={saved} />
        <div className="co-info-line">
          <span>Valores de referência</span>
          <Info label="Valores do consultório">
            O financeiro usa os lançamentos de cada consulta. As tarifas e taxas deste perfil servem
            de referência.
          </Info>
        </div>
      </div>
    </section>
  );
  if (!editing) return summary;

  const form = (
    <StepForm
      steps={[
        {
          title: "Como se chama o consultório?",
          help: "Esse nome identifica o consultório para os pacientes. Use pelo menos três caracteres.",
          body: (
            <div className="co-input-stack">
              <input
                {...field("practiceName")}
                aria-label="Nome do consultório"
                autoComplete="organization"
                required
                minLength={3}
                maxLength={180}
              />
              {first && (
                <button
                  type="button"
                  className="co-quiet"
                  disabled={busy}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Sair e configurar depois? As respostas desta configuração não serão salvas.",
                      )
                    )
                      void authStore.actions.logout();
                  }}
                >
                  Sair e configurar depois
                </button>
              )}
            </div>
          ),
          validate: () =>
            draft.practiceName.trim().length < 3 ? "Use pelo menos três caracteres." : undefined,
        },
        {
          title: "Qual é sua abordagem clínica?",
          help: "Escreva o nome da abordagem usada no consultório.",
          body: (
            <input
              {...field("clinicalApproach")}
              aria-label="Abordagem clínica"
              required
              minLength={2}
              maxLength={120}
            />
          ),
          validate: () =>
            draft.clinicalApproach.trim().length < 2 ? "Informe sua abordagem clínica." : undefined,
        },
        {
          title: "Como você atende?",
          help: "Esta modalidade aparece nas novas reservas feitas pelo paciente. Escolha híbrida se atende presencialmente e online.",
          body: (
            <Modality
              selected={draft.serviceModality}
              change={(mode) => setDraft({ ...draft, serviceModality: mode })}
            />
          ),
        },
        ...(draft.serviceModality !== "online"
          ? [
              {
                title: "Onde é o atendimento presencial?",
                help: "Inclua rua, número, cidade e as orientações necessárias para chegar ao consultório.",
                body: (
                  <input
                    {...field("inPersonAddress")}
                    aria-label="Endereço"
                    autoComplete="street-address"
                    required
                    minLength={5}
                    maxLength={255}
                  />
                ),
                validate: () =>
                  draft.inPersonAddress.trim().length < 5
                    ? "Informe o endereço do consultório."
                    : undefined,
              },
            ]
          : []),
        {
          title: "Qual é o valor da consulta?",
          help: "É um valor de referência em reais. No financeiro, registre o valor de cada consulta separadamente.",
          body: (
            <label>
              Valor em reais
              <input
                {...field("sessionPriceReais")}
                aria-label="Valor da consulta em reais"
                type="text"
                inputMode="decimal"
                required
                maxLength={8}
              />
            </label>
          ),
          validate: () => {
            const value = draft.sessionPriceReais.trim().replace(",", ".");
            return /^\d+(\.\d{1,2})?$/.test(value) && Number(value) <= 10000
              ? undefined
              : "Informe entre R$ 0,00 e R$ 10.000,00, com até duas casas decimais.";
          },
        },
        {
          title: "Quando o cancelamento é tardio?",
          help: "Considere as horas que faltam até o início da consulta. O prazo para o paciente alterar a reserva no app é definido em Disponibilidade.",
          body: (
            <label>
              Horas de antecedência
              <input
                {...field("lateCancellationWindowHours")}
                type="number"
                inputMode="numeric"
                required
                min={1}
                max={168}
              />
            </label>
          ),
        },
        {
          title: "Qual é a taxa de cancelamento tardio?",
          help: "Informe a porcentagem do valor da consulta. Use zero se não cobrar.",
          body: (
            <label>
              Taxa de cancelamento (%)
              <input
                {...field("lateCancellationFeePercent")}
                type="number"
                inputMode="numeric"
                required
                min={0}
                max={100}
              />
            </label>
          ),
        },
        {
          title: "Qual é a taxa por falta?",
          help: "Use uma porcentagem de zero a cem. A taxa é uma referência, sem cobrança automática.",
          body: (
            <label>
              Taxa de falta (%)
              <input
                {...field("noShowFeePercent")}
                type="number"
                inputMode="numeric"
                required
                min={0}
                max={100}
              />
            </label>
          ),
        },
        {
          title: "Quando lembrar da consulta?",
          help: "Indique de um a seis horários diferentes, entre 1 e 168 horas antes da consulta. Separe os números por vírgulas.",
          body: (
            <label>
              Horas de antecedência, separadas por vírgulas
              <input {...field("sessionReminderHoursBefore")} required maxLength={36} />
            </label>
          ),
          validate: () => {
            const text = draft.sessionReminderHoursBefore.trim();
            const hours = text.split(",").map(Number);
            if (
              !/^[0-9]+(\s*,\s*[0-9]+){0,5}$/.test(text) ||
              hours.some((value) => value < 1 || value > 168) ||
              new Set(hours).size !== hours.length
            )
              return "Informe de um a seis horários diferentes, entre 1 e 168 horas.";
          },
        },
        {
          title: "Quais canais quer usar?",
          help: "São preferências do consultório. A entrega depende dos serviços disponíveis e das permissões de cada pessoa.",
          body: (
            <div className="co-input-stack">
              <div className="co-options">
                {preferences.map(([key, title]) => (
                  <label key={key}>
                    {title}
                    <input
                      type="checkbox"
                      name={key}
                      checked={draft[key]}
                      onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
                    />
                  </label>
                ))}
              </div>
              <p>Você pode manter todos os canais desligados.</p>
            </div>
          ),
        },
        {
          title: "Como apresentar a triagem?",
          help: "Escolha o texto padrão ou escreva uma mensagem para receber novos pacientes.",
          body: (
            <select {...field("defaultTriageMode")} aria-label="Formato da triagem">
              <option value="standard">Usar mensagem padrão</option>
              <option value="custom">Escrever minha mensagem</option>
            </select>
          ),
        },
        ...(draft.defaultTriageMode === "custom"
          ? [
              {
                title: "Que mensagem quer mostrar?",
                help: "Apresente a triagem com uma mensagem de 10 a 500 caracteres. Evite informações que identifiquem pacientes.",
                body: (
                  <textarea
                    {...field("defaultTriageMessage")}
                    aria-label="Mensagem de apresentação"
                    rows={5}
                    required
                    minLength={10}
                    maxLength={500}
                  />
                ),
                validate: () =>
                  draft.defaultTriageMessage.trim().length < 10
                    ? "Escreva ao menos dez caracteres."
                    : undefined,
              },
            ]
          : []),
        {
          title: "Confira o consultório",
          help: "Revise as tarifas e as preferências de contato. Você pode voltar para corrigir qualquer resposta.",
          body: (
            <div className="co-input-stack">
              <Summary draft={draft} />
              <p>Os valores e taxas não geram cobranças automáticas.</p>
            </div>
          ),
        },
      ]}
      submitLabel={first ? "Salvar e abrir painel" : "Salvar consultório"}
      notice={
        <>
          {issue && <Failure message={issue} />}
          {notice}
        </>
      }
      busy={busy}
      onClose={
        first
          ? undefined
          : () => {
              reset();
              edit(false);
            }
      }
      onSubmit={(e, dismiss) => {
        e.preventDefault();
        const payload = toPracticeProfileUpsertPayload(draft);
        if (!payload) {
          warn("Volte e confira os valores e horários informados.");
          return;
        }
        void run(async () => {
          const updated = await api.upsert(token, payload);
          if (first) await authStore.actions.setOnboardingCompleted(updated.onboardingCompleted);
          else {
            setSaved(draftFromPracticeProfile(updated));
            dismiss(() => edit(false));
          }
        });
      }}
    />
  );
  return (
    <>
      {summary}
      {form}
    </>
  );
}
