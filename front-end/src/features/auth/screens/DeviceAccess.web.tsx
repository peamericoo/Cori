import { MotionLayout } from "../../office/Motion.web";
import { Disclosure } from "../../office/Disclosure.web";
import { useCallback, useEffect, useState } from "react";
import { Icon, Failure } from "../../office/ui.web";
import { createDeviceAccess, type PasskeyRecord } from "../api/deviceAccess";
import { passkeyMessage, supportsPasskeys } from "../api/passkeys";
import { useAuthStore } from "../hooks/useAuthStore";
import { readDevicePreference, writeDevicePreference } from "../storage/devicePreference";
import { authStore } from "../store/authStore";
import "./deviceAccess.css";

const api = createDeviceAccess();
function date(value: string) {
  return new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function AccessOptions() {
  const token = useAuthStore((s) => s.tokens?.accessToken);
  const automatic = useAuthStore((s) => s.tokens?.refreshToken === null);
  const [keys, setKeys] = useState<PasskeyRecord[]>([]);
  const [busy, setBusy] = useState("");
  const [notice, inform] = useState("");
  const [error, fail] = useState("");
  const [confirm, ask] = useState("");
  const [revision, retry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(() => retry((i) => i + 1), []);
  useEffect(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setFailed(false);
    void api
      .listPasskeys(token)
      .then(
        (result) => {
          if (active) setKeys(result);
        },
        () => {
          if (active) setFailed(true);
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, revision]);

  async function perform(action: "automatic" | "register" | "remove", id?: string) {
    if (busy || !token) return;
    setBusy(id ?? action);
    fail("");
    inform("");
    try {
      if (action === "automatic") {
        if (automatic) await authStore.actions.logout();
        else {
          await authStore.actions.enableAutomatic();
          inform("Entrada automática ativada.");
        }
      } else if (action === "register") {
        await authStore.actions.registerPasskey();
        inform("Chave de acesso cadastrada.");
        reload();
      } else if (id) {
        const result = await api.removePasskey(token, id);
        if (authStore.getState().tokens?.accessToken !== token) return;
        if (!result.success) throw new Error();
        if (keys.length === 1 && readDevicePreference() === "passkey") writeDevicePreference(null);
        if (result.current_revoked) {
          if (automatic) await authStore.actions.logout();
          else authStore.actions.invalidate(token);
          return;
        }
        inform("Chave removida da conta.");
        reload();
      }
    } catch (error) {
      fail(
        action === "register"
          ? passkeyMessage(error)
          : "Não foi possível atualizar o acesso. Tente novamente.",
      );
    } finally {
      setBusy("");
      ask("");
    }
  }

  return (
    <div className="da-settings">
      <div>
        <strong>Entrada automática</strong>
        <p>
          {automatic
            ? "Ativa neste navegador. Desativar encerra esta sessão."
            : "Só ative em um aparelho pessoal. Quem o desbloquear poderá entrar sem senha."}
        </p>
        <button
          type="button"
          disabled={!!busy}
          aria-busy={busy === "automatic"}
          onClick={() => void perform("automatic")}
        >
          {automatic ? "Desativar entrada automática" : "Ativar entrada automática"}
        </button>
      </div>
      <div>
        <strong>Chaves de acesso</strong>
        {loading ? (
          <p role="status">Consultando chaves…</p>
        ) : failed ? (
          <Failure message="Não foi possível consultar suas chaves." again={reload} />
        ) : keys.length === 0 ? (
          <p>Nenhuma chave cadastrada.</p>
        ) : (
          keys.map((item) => (
            <div className="da-row" key={item.id}>
              <span>Criada em {date(item.created_at)}</span>
              <p>
                {item.last_used_at ? "Último uso em " + date(item.last_used_at) : "Ainda sem uso"}
              </p>
              {confirm === item.id ? (
                <>
                  <p>As sessões abertas com esta chave serão encerradas.</p>
                  <div className="da-pair">
                    <button type="button" disabled={!!busy} onClick={() => ask("")}>
                      Voltar
                    </button>
                    <button
                      type="button"
                      disabled={!!busy}
                      className="co-danger"
                      aria-busy={busy === item.id}
                      onClick={() => void perform("remove", item.id)}
                    >
                      Confirmar remoção
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  className="danger"
                  disabled={!!busy}
                  onClick={() => ask(item.id)}
                >
                  Remover chave
                </button>
              )}
            </div>
          ))
        )}
        {supportsPasskeys() ? (
          <button
            type="button"
            disabled={!!busy}
            aria-busy={busy === "register"}
            onClick={() => void perform("register")}
          >
            <Icon name="key-outline" size={17} /> Adicionar chave de acesso
          </button>
        ) : (
          <p>Este navegador não permite criar uma chave de acesso.</p>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

export function DeviceAccess() {
  const patient = useAuthStore((s) => s.role === "patient");
  const [version, refresh] = useState(0);
  return (
    <Disclosure
      name={patient ? "settings" : undefined}
      className="da-access"
      onToggle={(event) => {
        if (event.currentTarget.open) refresh((value) => value + 1);
      }}
    >
      <summary>
        {!patient && <Icon name="shield-checkmark-outline" size={19} />}
        <span>Segurança de entrada</span>
        {!patient && <Icon name="chevron-down-outline" size={17} />}
      </summary>
      {version > 0 && (
        <MotionLayout>
          <AccessOptions key={version} />
        </MotionLayout>
      )}
    </Disclosure>
  );
}
