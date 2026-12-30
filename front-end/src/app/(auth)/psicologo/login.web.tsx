import { Welcome, firstVisit } from "../../../features/office/Welcome.web";
import { StepForm, Info } from "../../../features/office/Flow.web";
import { Landscape } from "../../../features/office/Landscape.web";
import { useCallback, useState } from "react";
import { useAuthStore } from "../../../features/auth/hooks/useAuthStore";
import { authStore } from "../../../features/auth/store/authStore";
import { getApiBaseUrl } from "../../../shared/config/env";
import { InstallApp } from "../../../features/office/InstallApp.web";
import { Go, Mark, Icon, ThemeSwitch, Failure } from "../../../features/office/ui.web";

export default function Login() {
  const loading = useAuthStore((s) => s.loading);
  const logoutUnconfirmed = useAuthStore((s) => s.logoutUnconfirmed);
  const [error, setError] = useState("");
  const [activate, setActivate] = useState(false);
  const [updated, setUpdated] = useState(false);
  const [visible, show] = useState(false);
  const [intro, play] = useState(firstVisit);
  const close = useCallback(() => play(false), []);
  const [second, next] = useState(false);
  if (intro) return <Welcome close={close} />;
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
          onClick={() => play(true)}
        >
          <Mark />
        </button>
      </aside>
      <section className={activate ? "is-activation" : ""}>
        {activate ? (
          <Activation
            close={(ok) => {
              setActivate(false);
              next(false);
              setUpdated(ok);
              setError("");
              show(false);
            }}
          />
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (loading) return;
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
                    ? "Sem conexão. Tente de novo quando estiver online."
                    : (err as { statusCode?: number }).statusCode === 429
                      ? "Aguarde antes de tentar de novo."
                      : "Não foi possível entrar. Confira seu e-mail e senha.",
                );
              }
            }}
          >
            <div className="co-hello" key={String(second)}>
              <h1>{second ? "Digite sua senha" : "Boas-vindas"}</h1>
            </div>
            {logoutUnconfirmed ? (
              <p className="co-error" role="alert">
                Você saiu deste aparelho, mas a sessão pode continuar ativa no servidor. Quando a
                conexão voltar, entre novamente e encerre o acesso anterior em Conta. Revogue também
                a permissão de notificações do Cori nas configurações do navegador.
              </p>
            ) : null}
            {updated && <p role="status">Senha salva. Entre usando sua nova senha.</p>}
            <label hidden={second}>
              E-mail
              <span className="co-field">
                <Icon name="mail-outline" size={19} />
                <input
                  type="email"
                  name="email"
                  aria-label="E-mail"
                  required
                  autoComplete="username"
                  placeholder="seu@email.com"
                />
              </span>
            </label>
            <label hidden={!second}>
              Senha
              <span className="co-field co-password">
                <Icon name="lock-closed-outline" size={19} />
                <input
                  name="password"
                  aria-label="Senha"
                  required={second}
                  disabled={!second}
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
            <div className="co-login-actions">
              {second && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={(e) => {
                    const el =
                      e.currentTarget.form?.querySelector<HTMLInputElement>('[name="password"]');
                    if (el) el.value = "";
                    show(false);
                    next(false);
                  }}
                >
                  Voltar
                </button>
              )}
              <button className="co-primary" disabled={loading}>
                {loading ? "Entrando…" : second ? "Entrar" : "Continuar"}
                <Icon name="arrow-forward-outline" />
              </button>
            </div>
            <button
              className="co-quiet co-recover"
              aria-label="Ativar acesso ou redefinir senha"
              type="button"
              onClick={() => setActivate(true)}
            >
              Ativar ou recuperar acesso
            </button>
            <div className="co-access">
              <Go path="/paciente/convite">
                <Icon name="mail-open-outline" size={17} />
                Convite
              </Go>
              <Info label={second ? "Senha" : "Como entrar"}>
                {second
                  ? "Use a senha da sua conta. Se esqueceu, peça um código ao consultório e toque em Ativar ou recuperar acesso."
                  : "Oi, eu sou a Cori! Digite o e-mail cadastrado no consultório. Se você recebeu um convite, toque em Convite. Para abrir um material ou uma consulta com código, escolha Usar código."}
              </Info>
              <Go path="/paciente/sessoes">
                <Icon name="key-outline" size={17} />
                Usar código
              </Go>
            </div>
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
          setError("Não foi possível confirmar a alteração. Verifique a conexão.");
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}
