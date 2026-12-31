import { useEffect, useRef, useState } from "react";
import { useAccessExit } from "../../office/Cascade.web";
import { Landscape } from "../../office/Landscape.web";
import { Icon, Mark } from "../../office/ui.web";
import { passkeyMessage, supportsPasskeys } from "../api/passkeys";
import { authStore } from "../store/authStore";
import "./deviceAccess.css";

export function SignInChoice() {
  useAccessExit();
  const title = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState<"passkey" | "automatic" | null>(null);
  const [error, setError] = useState("");
  const supported = supportsPasskeys();

  useEffect(() => title.current?.focus(), []);

  async function choose(mode: "passkey" | "automatic") {
    if (busy) return;
    setBusy(mode);
    setError("");
    try {
      if (mode === "passkey") await authStore.actions.registerPasskey();
      else await authStore.actions.enableAutomatic();
    } catch (error) {
      setError(
        mode === "passkey"
          ? passkeyMessage(error)
          : "Não foi possível ativar a entrada automática. Confira a conexão e as permissões de cookies.",
      );
      setBusy(null);
    }
  }
  return (
    <main className="co da-choice">
      <Landscape priority still tilt={false} />
      <section aria-labelledby="da-title">
        <Mark />
        <h1 ref={title} tabIndex={-1} id="da-title">
          Como quer entrar?
        </h1>
        <button
          type="button"
          className="da-option"
          aria-label="Usar chave de acesso"
          aria-describedby="da-key"
          disabled={!!busy || !supported}
          aria-busy={busy === "passkey"}
          onClick={() => void choose("passkey")}
        >
          <Icon name="key-outline" />
          <span>
            Usar chave de acesso
            <small id="da-key">
              {supported ? "Face ID, digital ou PIN do aparelho" : "Indisponível neste navegador"}
            </small>
          </span>
          <Icon name="chevron-forward-outline" size={17} />
        </button>
        <button
          type="button"
          className="da-option"
          aria-label="Entrar automaticamente"
          aria-describedby="da-automatic"
          disabled={!!busy}
          aria-busy={busy === "automatic"}
          onClick={() => void choose("automatic")}
        >
          <Icon name="phone-portrait-outline" />
          <span>
            Entrar automaticamente
            <small id="da-automatic">Sem senha. Só em aparelho pessoal.</small>
          </span>
          <Icon name="chevron-forward-outline" size={17} />
        </button>
        <button
          type="button"
          className="co-quiet"
          disabled={!!busy}
          onClick={authStore.actions.skipChoice}
        >
          Só desta vez
        </button>
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
  );
}
