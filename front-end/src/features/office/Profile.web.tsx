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
function ProfileEditor({
  initial,
  first,
  token,
}: {
  initial: PracticeProfileDraft;
  first: boolean;
  token: string;
}) {
  const [draft, setDraft] = useState(initial);
  const [issue, warn] = useState("");
  const { notice, run, busy, reset } = useSubmit();
  function field(key: keyof PracticeProfileDraft) {
    return {
      value: String(draft[key]),
      onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [key]: e.target.value }),
    };
  }
  return (
    <section>
      <header>
        <div>
          <small>{first ? "Primeiro acesso" : "Configurações"}</small>
          <h1>{first ? "Configure seu consultório" : "Consultório"}</h1>
          <p>Revise os valores e as políticas antes de salvar.</p>
        </div>
      </header>
      <form
        className="co-form co-sheet"
        onChange={() => {
          warn("");
          reset();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const payload = toPracticeProfileUpsertPayload(draft);
          if (
            !payload ||
            !/^[0-9]+(\s*,\s*[0-9]+){0,5}$/.test(draft.sessionReminderHoursBefore) ||
            payload.session_reminder_hours_before.some((n) => n < 1 || n > 168) ||
            new Set(payload.session_reminder_hours_before).size !==
              payload.session_reminder_hours_before.length
          ) {
            warn("Informe de um a seis horários diferentes, entre 1 e 168 horas.");
            return;
          }
          void run(async () => {
            const saved = await api.upsert(token, payload);
            if (first) await authStore.actions.setOnboardingCompleted(saved.onboardingCompleted);
          });
        }}
      >
        <h2>Identificação</h2>
        <div className="co-fields">
          <label>
            Nome do consultório
            <input {...field("practiceName")} required minLength={3} maxLength={180} />
          </label>
          <label>
            Abordagem clínica
            <input {...field("clinicalApproach")} required minLength={2} maxLength={120} />
          </label>
          <label>
            Modalidade
            <select {...field("serviceModality")}>
              <option value="online">Online</option>
              <option value="presential">Presencial</option>
              <option value="hybrid">Híbrida</option>
            </select>
          </label>
        </div>
        {draft.serviceModality !== "online" && (
          <label>
            Endereço
            <input {...field("inPersonAddress")} required minLength={5} maxLength={255} />
          </label>
        )}
        <h2>Consultas e faltas</h2>
        <div className="co-fields">
          <label>
            Valor da consulta em reais
            <input
              {...field("sessionPriceReais")}
              type="number"
              step="0.01"
              required
              min="0"
              max="10000"
            />
          </label>
          <label>
            Cancelamento tardio em horas
            <input
              {...field("lateCancellationWindowHours")}
              type="number"
              required
              min="1"
              max="168"
            />
          </label>
          <label>
            Taxa de cancelamento (%)
            <input
              {...field("lateCancellationFeePercent")}
              type="number"
              required
              min="0"
              max="100"
            />
          </label>
          <label>
            Taxa de falta (%)
            <input {...field("noShowFeePercent")} type="number" required min="0" max="100" />
          </label>
        </div>
        <h2>Lembretes</h2>
        <label>
          Horas de antecedência, separadas por vírgulas
          <input {...field("sessionReminderHoursBefore")} required />
        </label>
        <p>Preferências de canal. A entrega depende dos serviços configurados.</p>
        <div className="co-actions">
          {(
            [
              "notificationEmailEnabled",
              "notificationWhatsappEnabled",
              "notificationPushEnabled",
            ] as const
          ).map((key, i) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
              />
              {["E-mail", "WhatsApp", "Push"][i]}
            </label>
          ))}
        </div>
        <h2>Triagem</h2>
        <label>
          Formato
          <select {...field("defaultTriageMode")}>
            <option value="standard">Padrão</option>
            <option value="custom">Personalizado</option>
          </select>
        </label>
        {draft.defaultTriageMode === "custom" && (
          <label>
            Mensagem de apresentação
            <textarea {...field("defaultTriageMessage")} required minLength={10} maxLength={500} />
          </label>
        )}
        {issue && <Failure message={issue} />}
        {notice}
        <footer>
          <button className="co-primary" disabled={busy}>
            <Icon name="checkmark-outline" />
            {first ? "Salvar e abrir painel" : "Salvar consultório"}
          </button>
        </footer>
      </form>
    </section>
  );
}
