import { cue } from "../../../features/sounds/cues";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthStore } from "../../../features/auth/hooks/useAuthStore";
import { authStore } from "../../../features/auth/store/authStore";
import { realtimeStore } from "../../../features/realtime/store/realtimeStore";
import { useRealtimeStore } from "../../../features/realtime/hooks/useRealtimeStore";
import {
  Failure,
  Icon,
  Mark,
  ThemeSwitch,
  feedback,
  useResource,
  useToken,
} from "../../../features/office/ui.web";
import { Journal } from "../../../features/journal/Journal.web";
import { Account } from "../../../features/portal/Account.web";
import { Agenda, Schedule, zoneLabel, type Intent } from "../../../features/portal/Agenda.web";
import { Materials, type Drafts, type MaterialLink } from "../../../features/portal/Materials.web";
import { destinations, useGuide } from "../../../features/portal/Guide.web";
import { request } from "../../../features/portal/api";
import type { Home, Visit } from "../../../features/portal/model";
import "../../../features/portal/portal.css";

type Target = MaterialLink | { kind: "session"; id: string };
type Notice = Home["notifications"][number];

export default function Patient() {
  const owner = useAuthStore((s) => s.userId);
  return owner ? <Portal key={owner} owner={owner} /> : null;
}
function storedNotice() {
  try {
    return sessionStorage.getItem("cori.pending");
  } catch {
    return null;
  }
}
function Portal({ owner }: { owner: string }) {
  const [inbox] = useState(() => storedNotice() !== null);
  const [pushTarget, setPushTarget] = useState<string | null>(storedNotice);
  const token = useToken();
  const live = useRealtimeStore((s) => s.status === "connected");
  const { data, error, retry } = useResource(
    useCallback(() => request<Home>(token, "/v1/patient/home"), [token]),
  );
  const [online, connect] = useState(navigator.onLine);
  const [journal, setJournal] = useState<{ mood?: number }>();
  const closeJournal = useCallback(() => {
    setJournal(undefined);
    focusPage();
  }, []);
  const [tab, select] = useState(inbox ? 3 : 0);
  const [success, tell] = useState("");
  const [revisionNotice, showRevisionNotice] = useState(false);
  const [original, setOriginal] = useState<Visit>();
  const [pending, confirm] = useState<Intent>();
  const [busy, setBusy] = useState(false);
  const [problem, warn] = useState("");
  const [target, setTarget] = useState<Target>();
  const [drafts, setDrafts] = useState<Drafts>({});
  const [opening, setOpening] = useState("");
  const [noticeProblem, report] = useState("");
  const sending = useRef(false);
  const openingNotice = useRef(false);
  const body = useRef<HTMLElement>(null);
  const savedFocus = useRef<{ top: number; element: HTMLElement | null } | undefined>(undefined);
  const guide = useGuide(data ? owner : "", navigate, !inbox);
  function focusPage() {
    body.current?.scrollTo(0, 0);
    requestAnimationFrame(() =>
      body.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true }),
    );
  }
  function navigate(n: number, v?: Visit, item?: Target) {
    select(n);
    showRevisionNotice(false);
    tell("");
    report("");
    setOriginal(v);
    setTarget(item);
    focusPage();
  }
  function choose(n: number, v?: Visit, item?: Target) {
    guide.pause();
    navigate(n, v, item);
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
    setTarget(undefined);
    select(0);
    tell("");
    showRevisionNotice(true);
    body.current?.scrollTo(0, 0);
  }, [changed, busy]);
  function ask(action: Intent) {
    savedFocus.current = {
      top: body.current?.scrollTop ?? 0,
      element: document.activeElement as HTMLElement | null,
    };
    guide.pause();
    showRevisionNotice(false);
    warn("");
    tell("");
    confirm(action);
    focusPage();
  }
  function returnToEdit() {
    if (sending.current) return;
    confirm(undefined);
    requestAnimationFrame(() => {
      body.current?.scrollTo(0, savedFocus.current?.top ?? 0);
      savedFocus.current?.element?.focus({ preventScroll: true });
    });
  }
  async function execute() {
    if (!pending || changed || sending.current || !navigator.onLine) return;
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
      focusPage();
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 409) {
        retry();
        pending.onConflict?.();
      }
      warn(
        code === 409
          ? "A opção mudou ou o prazo terminou. Volte e confira os dados atualizados."
          : code === 422
            ? "Confira o preenchimento dos campos e tente novamente."
            : feedback(e, token),
      );
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    const follow = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      setPushTarget(typeof detail === "string" ? detail || "inbox" : storedNotice() || "inbox");
    };
    window.addEventListener("cori:pending", follow);
    return () => window.removeEventListener("cori:pending", follow);
  }, []);
  const checkedSnapshot = useRef<Home | undefined>(undefined);
  const followAuthorized = useRef<(item?: Notice) => void>(() => {});
  useEffect(() => {
    followAuthorized.current = (item) => {
      choose(3);
      if (item) void openNotice(item);
      else retry();
    };
  });
  // A push supplies only an inbox hint. Resolve it against this account's authorized
  // snapshot and defer navigation while the user is reviewing or sending an action.
  useEffect(() => {
    if (!data || pushTarget === null || pending || busy || openingNotice.current) return;
    const match = data.notifications.find((n) => n.id === pushTarget);
    if (!match && pushTarget !== "inbox" && !checkedSnapshot.current && !error) {
      checkedSnapshot.current = data;
      retry();
      return;
    }
    if (!match && checkedSnapshot.current === data && !error) return;
    checkedSnapshot.current = undefined;
    setPushTarget(null);
    try {
      sessionStorage.removeItem("cori.pending");
    } catch {
      /* memory-only event */
    }
    followAuthorized.current(match);
  }, [busy, data, opening, pending, pushTarget, error, retry]);
  async function openNotice(item: Notice) {
    if (openingNotice.current) return;
    openingNotice.current = true;
    setOpening(item.id);
    report("");
    try {
      if (!item.opened_at) {
        await request(token, "/v1/patient/notifications/" + item.id + "/open", "POST");
        retry();
      }
      const kind = item.entity_type;
      const id = item.entity_id;
      if (kind === "session" && id) choose(0, undefined, { kind, id });
      else if ((kind === "form" || kind === "activity") && id)
        choose(2, undefined, { kind, id, fromNotice: true });
      else tell("Aviso lido. Não há uma pendência para abrir.");
    } catch (e) {
      report(feedback(e, token));
    } finally {
      openingNotice.current = false;
      setOpening("");
    }
  }
  if (journal)
    return <Journal token={token} owner={owner} initialMood={journal.mood} leave={closeJournal} />;
  const notices = [...(data?.notifications ?? [])].sort(
    (a, b) => Number(!!a.opened_at) - Number(!!b.opened_at),
  );
  const count = notices.filter((n) => !n.opened_at).length;
  const guided = !!data && !pending && guide.active >= 0;
  const title =
    tab === 0
      ? target
        ? "Consulta"
        : "Meu espaço"
      : tab === 3
        ? "Avisos"
        : tab === 4
          ? "Minha conta"
          : null;
  return (
    <div className={"co pt" + (guided ? " with-guide" : "")}>
      <header className="pt-row">
        <Mark />
        <div className="pt-row">
          <span className={"pt-indicator" + (live && online ? " connected" : "")}>
            {!online ? "Sem internet" : live ? "Conectado" : "Sincronizando"}
          </span>
          {data && !pending && (
            <button className="co-quiet" onClick={retry} aria-label="Atualizar agenda e avisos">
              <Icon name="refresh-outline" />
            </button>
          )}
          <ThemeSwitch />
        </div>
      </header>
      <main ref={body} tabIndex={-1}>
        <div className="pt-content">
          {!online && (
            <div className="co-error" role="alert">
              Sem conexão. Confira os dados ao voltar. Nenhuma ação será enviada automaticamente.
            </div>
          )}
          {error && <Failure message={error} again={retry} />}
          {pending && (
            <section className="pt-stack pt-check" aria-labelledby="pt-confirm">
              <h1 tabIndex={-1} id="pt-confirm">
                {pending.title}
              </h1>
              {typeof pending.detail === "string" ? (
                <div className="pt-note">
                  <img src={pending.danger ? "/guide/cori4.png" : "/guide/cori5.png"} alt="" />
                  <p>{pending.detail}</p>
                </div>
              ) : (
                pending.detail
              )}
              {problem && <Failure message={problem} />}
              <button
                className={pending.danger ? "pt-danger" : "co-primary"}
                disabled={busy || !online}
                onClick={() => void execute()}
              >
                {busy ? "Aguarde…" : pending.label}
              </button>
              <button disabled={busy} onClick={returnToEdit}>
                <Icon name="arrow-back-outline" />
                Voltar
              </button>
            </section>
          )}
          <div hidden={!!pending}>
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
                {title && (
                  <div className="pt-row pt-heading">
                    <h1 tabIndex={-1} aria-live="polite">
                      {title}
                    </h1>
                    {tab === 0 &&
                      Intl.DateTimeFormat().resolvedOptions().timeZone !== data.timezone && (
                        <span className="pt-zone">
                          <Icon name="globe-outline" size={16} />
                          Horário de {zoneLabel(data.timezone)}
                        </span>
                      )}
                  </div>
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
                      journal={(mood) => {
                        guide.pause();
                        setJournal({ mood });
                      }}
                      materials={() => choose(2)}
                      data={data}
                      ask={ask}
                      focus={target?.id}
                      back={() => choose(3)}
                      change={(v) => choose(1, v)}
                    />
                  ) : tab === 1 ? (
                    <Schedule
                      key={original?.id ?? "new"}
                      data={data}
                      ask={ask}
                      original={original}
                      back={() => choose(0)}
                      interact={() => {
                        guide.pause();
                        focusPage();
                      }}
                    />
                  ) : tab === 2 ? (
                    <Materials
                      token={token}
                      zone={data.timezone}
                      ask={ask}
                      drafts={drafts}
                      setDrafts={setDrafts}
                      target={target?.kind === "session" ? undefined : target}
                      open={(item) => choose(2, undefined, item)}
                      notices={() => choose(3)}
                    />
                  ) : tab === 3 ? (
                    <section className="pt-list">
                      {!notices.length && (
                        <div className="pt-empty">
                          <img alt="" src="/guide/cori9.png" />
                          <p>Tudo em dia</p>
                        </div>
                      )}
                      {noticeProblem && <Failure message={noticeProblem} />}
                      {notices.map((n) => (
                        <button
                          key={n.id}
                          className="pt-item"
                          disabled={!!opening}
                          onClick={() => void openNotice(n)}
                        >
                          <Icon name={n.opened_at ? "mail-open-outline" : "mail-unread-outline"} />
                          <span>
                            {n.title}
                            <small>
                              {opening === n.id ? "Abrindo…" : n.opened_at ? "Lido" : "Novo"}
                            </small>
                          </span>
                          <Icon name="chevron-forward-outline" />
                        </button>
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
        </div>
      </main>
      {!pending && data && guide.panel}
      {!pending && (
        <nav aria-label="Área do paciente">
          {destinations.map(([title, icon], i) => (
            <button
              key={title}
              aria-current={tab === i ? "page" : undefined}
              className={guide.active === i ? "pt-spot" : ""}
              disabled={!!opening}
              onClick={() => choose(i)}
            >
              <Icon name={icon} size={22} />
              {title}
              {i === 3 && count > 0 && (
                <span className="pt-dot" aria-label={count + " avisos por ler"} />
              )}
            </button>
          ))}
          {data && !guided && (
            <button
              className="pt-call"
              type="button"
              aria-label={"Ajuda da Cori em " + destinations[tab][0]}
              onClick={() => guide.explain(tab)}
            >
              <img alt="" src="/guide/cori0.png" width="42" height="42" />
            </button>
          )}
        </nav>
      )}
    </div>
  );
}
