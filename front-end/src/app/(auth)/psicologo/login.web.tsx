import { StepForm, Info } from "../../../features/office/Flow.web";
import { Landscape } from "../../../features/office/Landscape.web";
import { useState, useRef } from "react";
import { supportsPasskeys } from "../../../features/auth/api/passkeys";
import { readDevicePreference } from "../../../features/auth/storage/devicePreference";
import { useAccessExit, useCascade } from "../../../features/office/Cascade.web";
import "./entry.css";
import { useAuthStore } from "../../../features/auth/hooks/useAuthStore";
import { authStore } from "../../../features/auth/store/authStore";
import { getApiBaseUrl } from "../../../shared/config/env";
import { InstallApp } from "../../../features/office/InstallApp.web";
import { Go, Mark, Icon, ThemeSwitch, Failure } from "../../../features/office/ui.web";

export default function Login() {
  useAccessExit();
  const [canUseKey] = useState(() => supportsPasskeys());
  const [options, setOptions] = useState(false);
  const [keyFirst, setKeyFirst] = useState(() => canUseKey && readDevicePreference() === "passkey");
  const title = useRef<HTMLHeadingElement>(null);
  function switchPanel(open: boolean) {
    setOptions(open);
    setError("");
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  }
  async function withKey() {
    setError("");
    try {
      await authStore.actions.loginWithPasskey();
    } catch {
      setError("Não foi possível usar a chave. Tente de novo ou entre com e-mail.");
    }
  }
  const loading = useAuthStore((s) => s.loading);
  const logoutUnconfirmed = useAuthStore((s) => s.logoutUnconfirmed);
  const [error, setError] = useState("");
  const [activate, setActivate] = useState(false);
  const [updated, setUpdated] = useState(false);
  const [visible, show] = useState(false);
  const [second, next] = useState(false);
  useCascade(".co-entry", [options, second, keyFirst, activate].join("/"));
  return (
    <main className="co co-login">
      <aside className="co-landscape">
        <Landscape priority tilt />
        <div className="co-sky-controls">
          <InstallApp compact />
          <ThemeSwitch />
        </div>
        <button
          className="co-replay"
          type="button"
          aria-label="Rever abertura"
          onClick={() => window.dispatchEvent(new Event("cori:replay"))}
        >
          <Mark />
        </button>
      </aside>
      <section className={activate ? "is-activation" : ""}>
        {activate ? (
          <Activation
            close={(ok) => {
              setActivate(false);
              setKeyFirst(false);
              setOptions(false);
              next(false);
              setUpdated(ok);
              setError("");
              show(false);
            }}
          />
        ) : (
          <form
            className="co-entry"
            data-options={options}
            onKeyDown={(e) => {
              if (options && e.key === "Escape" && !e.defaultPrevented) switchPanel(false);
            }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (loading || options) return;
              if (keyFirst) {
                await withKey();
                return;
              }
              setError("");
              const el = e.currentTarget;
              if (!second) {
                next(true);
                requestAnimationFrame(() =>
                  el.querySelector<HTMLInputElement>('[name="password"]')?.focus(),
                );
                return;
              }
              const fields = new FormData(el);
              try {
                await authStore.actions.login({
                  email: String(fields.get("email")).trim().toLowerCase(),
                  password: String(fields.get("password")),
                });
              } catch (err) {
                el.reset();
                next(false);
                show(false);
                setError(
                  !navigator.onLine
                    ? "Não foi possível entrar. Tente de novo em instantes."
                    : (err as { statusCode?: number }).statusCode === 429
                      ? "Aguarde antes de tentar de novo."
                      : "Não foi possível entrar. Confira seu e-mail e senha.",
                );
              }
            }}
          >
            <div className="co-hello" key={String(second)}>
              <h1 ref={title} tabIndex={-1}>
                {options ? "Como posso ajudar?" : second ? "Digite sua senha" : "Boas-vindas"}
              </h1>
            </div>
            {logoutUnconfirmed ? (
              <p className="co-error" role="alert">
                Você saiu deste aparelho, mas a sessão pode continuar ativa no servidor. Entre
                novamente e encerre o acesso anterior em Conta. Revogue também a permissão de
                notificações do Cori nas configurações do navegador.
              </p>
            ) : null}
            {updated && <p role="status">Senha salva. Entre usando sua nova senha.</p>}
            <label hidden={options || second || keyFirst}>
              <span className="co-entry-label">E-mail</span>
              <span className="co-field">
                <Icon name="mail-outline" size={19} />
                <input
                  type="email"
                  name="email"
                  aria-label="E-mail"
                  required={!options && !keyFirst}
                  disabled={options || keyFirst}
                  autoCapitalize="none"
                  autoComplete="username"
                  placeholder="seu@email.com"
                />
              </span>
            </label>
            <label hidden={!second || options}>
              <span className="co-entry-label">Senha</span>
              <span className="co-field co-password">
                <Icon name="lock-closed-outline" size={19} />
                <input
                  name="password"
                  aria-label="Senha"
                  required={second && !options}
                  disabled={!second || options}
                  autoComplete="current-password"
                  placeholder="Sua senha"
                  type={visible ? "text" : "password"}
                />
                <button
                  type="button"
                  className="co-quiet"
                  aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
                  onClick={() => show(!visible)}
                >
                  <Icon name={visible ? "eye-off-outline" : "eye-outline"} />
                </button>
              </span>
            </label>
            {error && <Failure message={error} />}
            {options ? (
              <div className="co-entry-links">
                {canUseKey && !keyFirst && (
                  <button type="button" disabled={loading} onClick={withKey}>
                    <Icon name="key-outline" size={19} /> Usar chave de acesso
                  </button>
                )}
                {keyFirst && (
                  <button
                    type="button"
                    onClick={() => {
                      setKeyFirst(false);
                      switchPanel(false);
                    }}
                  >
                    <Icon name="mail-outline" size={19} /> Entrar com e-mail
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Ativar acesso ou redefinir senha"
                  onClick={() => setActivate(true)}
                >
                  <Icon name="lock-closed-outline" size={19} /> Ativar ou recuperar acesso
                </button>
                <Go path="/paciente/convite">
                  <Icon name="mail-open-outline" size={19} /> Abrir convite
                </Go>
                <Go path="/paciente/sessoes">
                  <Icon name="key-outline" size={19} /> Usar código
                </Go>
                <div className="co-entry-guide">
                  <Info label="Como entrar">
                    Oi, eu sou a Cori! Use o e-mail do seu cadastro. Se recebeu um convite, escolha
                    Abrir convite. Para criar uma senha ou recuperar a sua, escolha Ativar ou
                    recuperar acesso.
                  </Info>
                  <span>Ajuda da Cori</span>
                </div>
                <button type="button" className="co-quiet" onClick={() => switchPanel(false)}>
                  <Icon name="arrow-back-outline" size={18} /> Voltar
                </button>
              </div>
            ) : (
              <>
                <div className="co-login-actions">
                  {second && (
                    <button
                      type="button"
                      disabled={loading}
                      aria-label="Voltar"
                      onClick={(e) => {
                        const el =
                          e.currentTarget.form?.querySelector<HTMLInputElement>(
                            '[name="password"]',
                          );
                        if (el) el.value = "";
                        show(false);
                        next(false);
                        setError("");
                        requestAnimationFrame(() =>
                          document
                            .querySelector<HTMLInputElement>('.co-entry [name="email"]')
                            ?.focus(),
                        );
                      }}
                    >
                      <Icon name="arrow-back-outline" />
                    </button>
                  )}
                  <button
                    key={keyFirst ? "passkey" : second ? "password" : "email"}
                    type="submit"
                    className="co-primary"
                    disabled={loading}
                  >
                    {keyFirst && <Icon name="key-outline" />}
                    {loading
                      ? "Entrando…"
                      : keyFirst
                        ? "Usar chave de acesso"
                        : second
                          ? "Entrar"
                          : "Continuar"}
                    {!keyFirst && <Icon name="arrow-forward-outline" />}
                  </button>
                </div>
                <button
                  type="button"
                  className="co-quiet co-alternatives"
                  onClick={() => (second ? setActivate(true) : switchPanel(true))}
                  disabled={loading}
                >
                  {second ? "Esqueci minha senha" : "Outras formas de entrar"}
                  <Icon name="chevron-forward-outline" size={15} />
                </button>
              </>
            )}
          </form>
        )}
      </section>
    </main>
  );
}

function Activation({ close }: { close: (success: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [revision, reset] = useState(0);
  const [error, setError] = useState("");
  return (
    <StepForm
      key={revision}
      busy={busy}
      onClose={() => close(false)}
      submitLabel="Salvar nova senha"
      notice={error && <Failure message={error} />}
      steps={[
        {
          title: "Qual é o código de acesso?",
          help: "Use o código de uso único que recebeu do consultório. Cole o código inteiro aqui.",
          body: (
            <>
              <label>
                Código de acesso
                <input
                  name="code"
                  required
                  type="password"
                  autoComplete="off"
                  minLength={32}
                  maxLength={128}
                />
              </label>
              <button type="button" onClick={() => close(false)}>
                Voltar ao login
              </button>
            </>
          ),
        },
        {
          title: "Crie uma senha",
          help: "Escolha de 12 a 128 caracteres. Use uma senha diferente das suas outras contas.",
          body: (
            <label>
              Nova senha, de 12 a 128 caracteres
              <input
                name="password"
                required
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
              />
            </label>
          ),
        },
        {
          title: "Confirme sua senha",
          help: "Digite a mesma senha de novo. Ao salvar, você volta para a entrada.",
          body: (
            <label>
              Repita a senha
              <input
                name="again"
                required
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
              />
            </label>
          ),
          validate: (form) => {
            const data = new FormData(form);
            return data.get("again") !== data.get("password")
              ? "As senhas não coincidem."
              : undefined;
          },
        },
      ]}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const form = e.currentTarget;
        const fields = new FormData(form);
        const password = fields.get("password");
        if (password !== fields.get("again")) {
          setError("As senhas não coincidem.");
          return;
        }
        setBusy(true);
        try {
          const response = await fetch(getApiBaseUrl() + "/auth/activate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ password, token: String(fields.get("code")).trim() }),
          });
          if (!response.ok) {
            setError(
              response.status === 429
                ? "Aguarde antes de tentar de novo."
                : "Código expirado ou inválido. Solicite outro pelo canal seguro.",
            );
            form.reset();
            reset(revision + 1);
            return;
          }
          form.reset();
          close(true);
        } catch {
          setError(
            "Não foi possível confirmar a alteração. Confira os dados antes de tentar de novo.",
          );
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
