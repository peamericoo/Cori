import { useCallback, useState } from "react";
import { Info } from "../office/Flow.web";
import { Failure, Icon, useResource, useSubmit } from "../office/ui.web";
import { request } from "./api";
import { webKey } from "./model";

type Config = { available: boolean; public_key: string | null };
const endpoint = "/v1/push/subscription";

async function manager() {
  let timer: number | undefined;
  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(reject, 8000);
      }),
    ]);
    return reg.pushManager;
  } finally {
    window.clearTimeout(timer);
  }
}
function ReminderChoice({ token }: { token: string }) {
  const path = "/v1/push/reminders";
  const { data, error, retry } = useResource(
    useCallback(() => request<{ enabled: boolean }>(token, path), [token]),
    false,
  );
  const { busy, run, notice } = useSubmit();
  if (error) return <Failure message={error} again={retry} />;
  if (!data) return <p>Consultando preferências…</p>;
  return (
    <section className="pt-stack">
      <p>Os lembretes dependem do consultório e da conexão.</p>
      <button
        type="button"
        disabled={busy}
        aria-pressed={data.enabled}
        onClick={() =>
          void run(
            async () => {
              await request(token, path, "PUT", { enabled: !data.enabled });
              retry();
            },
            data.enabled ? "Lembretes desativados." : "Preferência de lembretes salva.",
          )
        }
      >
        <Icon name="alarm-outline" />
        {data.enabled ? "Desativar lembretes de consulta" : "Permitir lembretes de consulta"}
      </button>
      {notice}
    </section>
  );
}
export function PushSettings({
  token,
  onChange,
  patient = false,
}: {
  token: string;
  onChange?: () => void;
  patient?: boolean;
}) {
  const status = useResource(
    useCallback(async () => {
      const [config, sub] = await Promise.all([
        request<Config>(token, "/v1/push/config"),
        request<{ enabled: boolean }>(token, endpoint),
      ]);
      return { ...config, ...sub };
    }, [token]),
    false,
  );
  const { busy, run, notice, reset } = useSubmit();
  const [hint, setHint] = useState("");
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const home =
    matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone;
  const supported =
    window.isSecureContext &&
    "Notification" in window &&
    "PushManager" in window &&
    "serviceWorker" in navigator;
  const unavailable =
    ios && !home
      ? "No iPhone com iOS 16.4 ou mais recente, adicione o Cori à Tela de Início e abra pelo ícone para permitir avisos."
      : !supported
        ? "Este navegador não oferece avisos. Acompanhe as atualizações dentro do Cori."
        : Notification.permission === "denied"
          ? "Avisos bloqueados. Para permitir, abra os ajustes de notificações do sistema ou do navegador."
          : !status.data?.available
            ? "Os avisos fora do Cori ainda estão indisponíveis neste ambiente."
            : "";
  const enabled = status.data?.enabled;
  function toggle() {
    reset();
    setHint("");
    if (enabled) {
      void run(async () => {
        await request(token, endpoint, "DELETE");
        status.retry();
        onChange?.();
        if (supported)
          try {
            const subscription = await (await manager()).getSubscription();
            if (subscription && !(await subscription.unsubscribe())) throw new Error();
          } catch {
            setHint(
              "Revogue a permissão nos ajustes deste aparelho para concluir a remoção local.",
            );
          }
      }, "Avisos desta sessão desativados.");
      return;
    }
    const key = status.data?.public_key;
    if (!key || unavailable) return;
    // Safari requires a direct user gesture. Never request permission during rendering or installation.
    const permission = Notification.requestPermission();
    void run(async () => {
      const allowed = await permission;
      if (allowed !== "granted") {
        setHint(
          allowed === "denied"
            ? "Permissão negada. Você pode alterar a escolha nos ajustes."
            : "Permissão adiada. Você pode tentar de novo quando quiser.",
        );
        return;
      }
      const push = await manager();
      let sub = await push.getSubscription();
      const bytes = webKey(key);
      if (
        sub?.options.applicationServerKey &&
        !bytes.every((b, i) => b === new Uint8Array(sub!.options.applicationServerKey!)[i])
      ) {
        await sub.unsubscribe();
        sub = null;
      }
      const current =
        sub ?? (await push.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }));
      try {
        await request(token, endpoint, "PUT", current.toJSON());
      } catch (error) {
        if (!sub) await current.unsubscribe().catch(() => false);
        if ((error as { statusCode?: number }).statusCode === 409) {
          setHint(
            "Este navegador já tem uma inscrição. Revogue a permissão nos ajustes e tente novamente.",
          );
          return;
        }
        throw error;
      }
      status.retry();
      onChange?.();
      setHint("Avisos ativados nesta sessão.");
    }, "");
  }
  return (
    <section className="cori-push" style={{ display: "grid", gap: 12 }}>
      {!patient && <strong>Avisos neste aparelho</strong>}
      {status.error ? (
        <Failure message={status.error} again={status.retry} />
      ) : !status.data ? (
        <p role="status">Verificando disponibilidade…</p>
      ) : (
        <>
          {unavailable && <p>{unavailable}</p>}
          {(enabled || !unavailable) && (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <p>O alerta mostra só que há uma atualização.</p>
                <Info label="Privacidade dos avisos">
                  O nome Cori pode aparecer na tela bloqueada. Para abrir uma pendência, entre na
                  sua conta.
                </Info>
              </div>
              <button type="button" onClick={toggle} disabled={busy}>
                <Icon name={enabled ? "notifications-off-outline" : "notifications-outline"} />
                {enabled ? "Desativar neste aparelho" : "Permitir avisos neste aparelho"}
              </button>
            </>
          )}
        </>
      )}
      {patient && enabled && <ReminderChoice token={token} />}
      {hint && <p role="status">{hint}</p>}
      {notice}
    </section>
  );
}
