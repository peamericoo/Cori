import { ThemeChoices } from "../office/ThemeChoices.web";
import { SoundSettings } from "../sounds/SoundSettings.web";
import { useCallback, useState, type ReactNode } from "react";
import { authStore } from "../auth/store/authStore";
import { Icon, Failure, useResource } from "../office/ui.web";
import { InstallApp } from "../office/InstallApp.web";
import { PushSettings } from "./PushSettings.web";
import { format, type Home } from "./model";
import type { Intent } from "./Agenda.web";
import { request } from "./api";

type Session = { current: boolean; id: string; expires_at: string };
const choices = {
  access: "Acesso aos meus dados",
  correction: "Correção de cadastro",
  deletion: "Exclusão de dados",
};
export function Account({
  data,
  token,
  ask,
  refresh,
  guide,
}: {
  data: Home;
  token: string;
  ask: (i: Intent) => void;
  refresh: () => void;
  guide: ReactNode;
}) {
  const {
    data: sessions,
    error,
    retry,
  } = useResource(useCallback(() => request<Session[]>(token, "/auth/sessions"), [token]));
  const [kind, setKind] = useState<keyof typeof choices>("access");
  return (
    <div className="pt-stack">
      <section className="pt-stack">
        <h2>{data.patient_name}</h2>
        <p>{data.practice_name}</p>
        {guide}
        <InstallApp />
      </section>
      <ThemeChoices />
      <SoundSettings />
      <PushSettings patient key={String(data.push_enabled)} token={token} onChange={refresh} />
      {data.push_enabled && (
        <button
          onClick={() =>
            ask({
              title: "Desativar todos os avisos externos?",
              detail:
                "Você continua recebendo atualizações na aba Avisos. Para voltar a receber alertas, ative cada aparelho novamente.",
              label: "Desativar em todos",
              method: "PUT",
              payload: { push_enabled: false },
              path: "/v1/patient/preferences",
              success: "Avisos externos desativados.",
            })
          }
        >
          Desativar em todos os aparelhos
        </button>
      )}
      <details>
        <summary>Meus acessos</summary>
        <p>Encerre acessos que não reconhecer.</p>
        {error ? (
          <Failure message={error} again={retry} />
        ) : !sessions ? (
          <p>Consultando…</p>
        ) : (
          sessions.map((s, i) => (
            <div key={s.id} className="pt-visit">
              <b>{s.current ? "Esta sessão" : "Outra sessão " + (i + 1)}</b>
              <p>
                {format(s.expires_at, data.timezone, { dateStyle: "medium", timeStyle: "short" })}
              </p>
              {!s.current && (
                <button
                  onClick={() =>
                    ask({
                      title: "Encerrar este acesso?",
                      detail: "Será necessário entrar novamente nessa sessão.",
                      label: "Encerrar acesso",
                      path: "/auth/sessions/" + s.id,
                      method: "DELETE",
                      danger: true,
                      success: "Acesso encerrado.",
                      after: retry,
                    })
                  }
                >
                  Encerrar sessão {i + 1}
                </button>
              )}
            </div>
          ))
        )}
      </details>
      <details>
        <summary>Dados e privacidade</summary>
        <div className="pt-stack">
          <p>
            O consultório usa seus dados para organizar o atendimento. Só use este aplicativo em um
            aparelho de confiança.
          </p>
          <label>
            O que você deseja solicitar?
            <select value={kind} onChange={(e) => setKind(e.target.value as keyof typeof choices)}>
              {Object.entries(choices).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <p>
            O pedido será registrado para análise do consultório. A exclusão depende das obrigações
            legais de guarda.
          </p>
          <button
            onClick={() =>
              ask({
                title: "Registrar solicitação?",
                detail: choices[kind],
                label: "Registrar pedido",
                path: "/v1/patient/privacy",
                payload: { kind },
                success: "Solicitação registrada. Acompanhe com o consultório.",
              })
            }
          >
            <Icon name="lock-closed-outline" />
            Solicitar análise
          </button>
        </div>
      </details>
      <p>
        Se sair sem internet, a sessão pode continuar ativa no servidor. Ao retornar, encerre o
        acesso anterior em Meus acessos e confira as permissões do navegador.
      </p>
      <button onClick={() => void authStore.actions.logout()}>
        <Icon name="log-out-outline" />
        Sair da conta
      </button>
    </div>
  );
}
