import { cue } from "../../../features/sounds/cues";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthStore } from "../../../features/auth/hooks/useAuthStore";
import { authStore } from "../../../features/auth/store/authStore";
import { realtimeStore } from "../../../features/realtime/store/realtimeStore";
import { useRealtimeStore } from "../../../features/realtime/hooks/useRealtimeStore";
import {
  Dialog,
  Failure,
  Icon,
  Mark,
  ThemeSwitch,
  feedback,
  useResource,
  useToken,
} from "../../../features/office/ui.web";
import { Account } from "../../../features/portal/Account.web";
import { Agenda, Schedule, type Intent } from "../../../features/portal/Agenda.web";
import { Materials } from "../../../features/portal/Materials.web";
import { destinations, useGuide } from "../../../features/portal/Guide.web";
import { request } from "../../../features/portal/api";
import type { Home, Visit } from "../../../features/portal/model";
import "../../../features/portal/portal.css";

export default function Patient() {
  const owner = useAuthStore((s) => s.userId);
  return owner ? <Portal key={owner} owner={owner} /> : null;
}
function Portal({ owner }: { owner: string }) {
  const token = useToken();
  const live = useRealtimeStore((s) => s.status === "connected");
  const { data, error, retry } = useResource(
    useCallback(() => request<Home>(token, "/v1/patient/home"), [token]),
  );
  const [online, connect] = useState(navigator.onLine);
  const [tab, select] = useState(0);
  const [success, tell] = useState("");
  const [revisionNotice, showRevisionNotice] = useState(false);
  const [original, setOriginal] = useState<Visit>();
  const [pending, confirm] = useState<Intent>();
  const [busy, setBusy] = useState(false);
  const [problem, warn] = useState("");
  const sending = useRef(false);
  const body = useRef<HTMLElement>(null);
  const guide = useGuide(data ? owner : "", navigate);
  function navigate(n: number, v?: Visit) {
    select(n);
    showRevisionNotice(false);
    tell("");
    setOriginal(v);
    body.current?.scrollTo(0, 0);
  }
  useEffect(() => {
    const update = () => connect(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    if (tab !== 1 || !live) return;
    const watch = () => realtimeStore.actions.watchSlots(!document.hidden);
    watch();
    document.addEventListener("visibilitychange", watch);
    return () => {
      document.removeEventListener("visibilitychange", watch);
      realtimeStore.actions.watchSlots(false);
    };
  }, [tab, live]);
  const editing = original ?? pending?.visit;
  const changed = Boolean(
    editing &&
    data &&
    !data.sessions.some((item) => item.id === editing.id && item.updated_at === editing.updated_at),
  );
  useEffect(() => {
    if (!changed || busy || sending.current) return;
    confirm(undefined);
    setOriginal(undefined);
    select(0);
    tell("");
    showRevisionNotice(true);
    body.current?.scrollTo(0, 0);
  }, [changed, busy]);
  function ask(action: Intent) {
    showRevisionNotice(false);
    warn("");
    tell("");
    confirm(action);
  }
  async function execute() {
    if (!pending || changed || sending.current) return;
    sending.current = true;
    setBusy(true);
    warn("");
    try {
      await request(token, pending.path, pending.method ?? "POST", pending.payload, pending.key);
      retry();
      pending.after?.();
      confirm(undefined);
      tell(pending.success);
      if (token === authStore.getState().tokens?.accessToken) void cue("saved");
      body.current?.scrollTo(0, 0);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 409) retry();
      warn(
        code === 409
          ? "Esta opção mudou ou o prazo terminou. Feche e confira os dados atualizados."
          : code === 422
            ? "Confira o preenchimento dos campos e tente novamente."
            : feedback(e, token),
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  const titles = [
    "Meu espaço",
    original ? "Reagendar" : "Horários livres",
    "Materiais",
    "Avisos",
    "Minha conta",
  ];
  const count = data?.notifications.filter((n) => !n.opened_at).length ?? 0;
  return (
    <div className={"co pt" + (data && guide.active >= 0 ? " with-guide" : "")}>
      <header className="pt-row">
        <Mark />
        <div className="pt-row">
          <span className={"pt-indicator" + (live && online ? " connected" : "")}>
            {!online ? "Sem internet" : live ? "Conectado" : "Sincronizando"}
          </span>
          <ThemeSwitch />
        </div>
      </header>
      <main ref={body} tabIndex={-1}>
        <div className="pt-content">
          {!online && (
            <div className="co-error" role="alert">
              Sem conexão. Os dados podem estar desatualizados. Confira a agenda quando a internet
              voltar. Nenhuma ação será enviada automaticamente.
            </div>
          )}
          {error && <Failure message={error} again={retry} />}
          {!data ? (
            <div className="pt-empty">
              <img src="/guide/cori9.png" alt="" />
              <p role="status">
                {error ? "Não foi possível abrir sua agenda." : "Buscando sua agenda…"}
              </p>
              <button onClick={() => void authStore.actions.logout()}>Sair da conta</button>
            </div>
          ) : (
            <>
              <div className="pt-row pt-heading">
                <h1 aria-live="polite">{titles[tab]}</h1>
                <button className="co-quiet" onClick={retry} aria-label="Atualizar agenda e avisos">
                  <Icon name="refresh-outline" />
                </button>
              </div>
              {(tab === 0 || tab === 1) && (
                <p className="pt-zone">
                  <Icon name="globe-outline" size={15} /> Horário de{" "}
                  {data.timezone === "America/Sao_Paulo"
                    ? "São Paulo"
                    : data.timezone.replaceAll("_", " ").replace("America/", "")}
                </p>
              )}
              {revisionNotice && (
                <div role="alert" className="co-error">
                  A consulta mudou. Confira a agenda antes de continuar.
                </div>
              )}
              {success && (
                <div role="status" className="co-success">
                  <img alt="" src="/guide/cori6.png" />
                  {success}
                </div>
              )}
              <div key={tab} className="pt-page">
                {tab === 0 ? (
                  <Agenda
                    materials={() => {
                      guide.pause();
                      navigate(2);
                    }}
                    data={data}
                    ask={ask}
                    change={(v) => {
                      guide.pause();
                      navigate(1, v);
                    }}
                  />
                ) : tab === 1 ? (
                  <Schedule data={data} ask={ask} original={original} back={() => navigate(0)} />
                ) : tab === 2 ? (
                  <Materials token={token} zone={data.timezone} ask={ask} />
                ) : tab === 3 ? (
                  <section>
                    {!data.notifications.length && (
                      <div className="pt-empty">
                        <img alt="" src="/guide/cori9.png" />
                        <h2>Tudo em dia</h2>
                      </div>
                    )}
                    {data.notifications.map((n) => (
                      <div key={n.id} className="pt-note">
                        <Icon name={n.opened_at ? "mail-open-outline" : "mail-unread-outline"} />
                        <span>{n.title}</span>
                        {n.opened_at ? (
                          <span className="muted">Lido</span>
                        ) : (
                          <button
                            onClick={() =>
                              ask({
                                title: "Marcar como lido?",
                                detail: n.title,
                                path: "/v1/patient/notifications/" + n.id + "/open",
                                label: "Marcar como lido",
                                success: "Aviso lido.",
                              })
                            }
                          >
                            Ler aviso
                          </button>
                        )}
                      </div>
                    ))}
                  </section>
                ) : (
                  <Account
                    data={data}
                    token={token}
                    ask={ask}
                    refresh={retry}
                    guide={guide.restart}
                  />
                )}
              </div>
            </>
          )}
        </div>
      </main>
      {data && guide.panel}
      <nav aria-label="Área do paciente">
        {destinations.map(([title, icon], i) => (
          <button
            key={title}
            aria-current={tab === i ? "page" : undefined}
            className={guide.active === i ? "pt-spot" : ""}
            onClick={() => {
              guide.pause();
              navigate(i);
              body.current?.focus();
            }}
          >
            <Icon name={icon} size={22} />
            {title}
            {i === 3 && count > 0 && (
              <span className="pt-dot" aria-label={count + " avisos por ler"} />
            )}
          </button>
        ))}
      </nav>
      {pending && (
        <Dialog busy={busy} title={pending.title} close={() => confirm(undefined)}>
          <div className="pt-stack">
            <div className="pt-note">
              <img src={pending.danger ? "/guide/cori4.png" : "/guide/cori5.png"} alt="" />
              <p>{pending.detail}</p>
            </div>
            {problem && <Failure message={problem} />}
            {!online && (
              <p role="alert">Sem conexão. Aguarde a internet voltar e confira a agenda.</p>
            )}
            <button
              className={pending.danger ? "pt-danger" : "co-primary"}
              disabled={busy || !online}
              onClick={() => void execute()}
            >
              {busy ? "Aguarde…" : pending.label}
            </button>
            <button disabled={busy} onClick={() => confirm(undefined)}>
              Voltar
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
