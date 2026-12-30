import { useState } from "react";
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
  return (
    <main className="co co-login">
      <aside className="co-landscape">
        <img src="/serra.webp" alt="" fetchPriority="high" />
        <div className="co-sky-controls">
          <InstallApp compact />
          <ThemeSwitch />
        </div>
        <Mark />
      </aside>
      <section className={activate ? "is-activation" : ""}>
        {activate ? (
          <Activation
            close={(ok) => {
              setActivate(false);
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
              const fields = new FormData(el);
              try {
                await authStore.actions.login({
                  email: String(fields.get("email")).trim().toLowerCase(),
                  password: String(fields.get("password")),
                });
              } catch (err) {
                el.reset();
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
            <h1>Boas-vindas</h1>
            {logoutUnconfirmed ? (
              <p className="co-error" role="alert">
                Você saiu deste aparelho, mas a sessão pode continuar ativa no servidor. Quando a
                conexão voltar, entre novamente e encerre o acesso anterior em Conta. Revogue também
                a permissão de notificações do Cori nas configurações do navegador.
              </p>
            ) : null}
            {updated && <p role="status">Senha salva. Entre usando sua nova senha.</p>}
            <label>
              E-mail
              <span className="co-field">
                <Icon name="mail-outline" size={19} />
                <input
                  type="email"
                  name="email"
                  required
                  autoComplete="username"
                  placeholder="seu@email.com"
                />
              </span>
            </label>
            <label>
              Senha
              <span className="co-field co-password">
                <Icon name="lock-closed-outline" size={19} />
                <input
                  name="password"
                  required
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
            <button className="co-primary" disabled={loading}>
              {loading ? "Entrando…" : "Entrar"}
              <Icon name="arrow-forward-outline" />
            </button>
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
  const [error, setError] = useState("");
  return (
    <form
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
    >
      <h1>Definir senha</h1>
      <p>Use o código de uso único do consultório.</p>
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
      {error && <Failure message={error} />}
      <button className="co-primary" disabled={busy}>
        Salvar nova senha
      </button>
      <button type="button" disabled={busy} onClick={() => close(false)}>
        Voltar ao login
      </button>
    </form>
  );
}
