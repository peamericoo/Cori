import { Landscape } from "../../../features/office/Landscape.web";
import { transitionContent } from "../../../features/office/Motion.web";
import { cue } from "../../../features/sounds/cues";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthStore } from "../../../features/auth/hooks/useAuthStore";
import { authStore } from "../../../features/auth/store/authStore";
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
import { Agenda, zoneLabel, type Intent } from "../../../features/portal/Agenda.web";
import { destinations, useGuide } from "../../../features/portal/Guide.web";
import { request } from "../../../features/portal/api";
import type { Home, Visit } from "../../../features/portal/model";
import "../../../features/portal/portal.css";

type Target = { kind: "session"; id: string };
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
  const [tab, select] = useState(inbox ? 2 : 0);
  const [success, tell] = useState("");
  const [revisionNotice, showRevisionNotice] = useState(false);
  const [note, writeNote] = useState("");
  const [review, reviewNote] = useState(false);
  const [saved, setSaved] = useState<Visit>();
  const [pending, confirm] = useState<Intent>();
  const [busy, setBusy] = useState(false);
  const [problem, warn] = useState("");
  const [target, setTarget] = useState<Target>();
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
  function navigate(n: number, item?: Target) {
    select(n);
    showRevisionNotice(false);
    tell("");
    report("");

    setTarget(item);
    focusPage();
  }
  function choose(n: number, item?: Target) {
    guide.pause();
    navigate(n, item);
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
  const editing = pending?.visit;
  // An accepted reply must not briefly reopen the old proposal during a slow reload.
  const current =
    data && saved
      ? {
          ...data,
          sessions: data.sessions.map((v) =>
            v.id === saved.id && Date.parse(v.updated_at) < Date.parse(saved.updated_at)
              ? saved
              : v,
          ),
        }
      : data;
  const changed = Boolean(
    editing &&
    current &&
    !current.sessions.some(
      (item) => item.id === editing.id && item.updated_at === editing.updated_at,
    ),
  );
  useEffect(() => {
    if (!changed || busy || sending.current) return;
    confirm(undefined);
    writeNote("");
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
    writeNote("");
    reviewNote(false);
    confirm(action);
    focusPage();
  }
  function returnToEdit() {
    if (sending.current) return;
    writeNote("");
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
      const payload =
        note.trim() && pending.message
          ? { ...pending.payload, text: note.trim() }
          : pending.payload;
      const result = await request<Visit>(
        token,
        pending.path,
        pending.method ?? "POST",
        payload,
        pending.key,
      );
      if (token !== authStore.getState().tokens?.accessToken) return;
      if (pending.visit && result?.id === pending.visit.id) setSaved(result);
      writeNote("");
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
      }
      warn(
        code === 409
          ? "A consulta mudou ou o prazo terminou. Confira os dados atualizados."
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
      choose(2);
      if (item) void openNotice(item);
      else retry();
    };
  });
  // A push supplies only an inbox hint. Resolve it against this account's authorized
  // snapshot and defer navigation while the user is reviewing or sending an action.
  useEffect(() => {
    if (!data || pushTarget === null || pending || busy || openingNotice.current) return;
    const match = data.notifications.find((n) => n.entity_type !== "form" && n.id === pushTarget);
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
      if (kind === "session" && id) choose(0, { kind, id });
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
  const notices = (data?.notifications ?? [])
    .filter((n) => n.entity_type !== "form")
    .sort((a, b) => Number(!!a.opened_at) - Number(!!b.opened_at));
  const count = notices.filter((n) => !n.opened_at).length;
  const guided = !!data && !pending && guide.active >= 0;
  const title = target
    ? "Consulta"
    : ["Meu espaço", "Minhas consultas", "Avisos", "Minha conta"][tab];
  const scene = target ? "visits" : (["welcome", "visits", "notices", "account"] as const)[tab];
  const writing = !!pending?.message && !review;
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
              <div className={writing ? undefined : "co-vista"}>
                {!writing && <Landscape scene="response" />}
                <h1 tabIndex={-1} id="pt-confirm">
                  {pending.title}
                </h1>
              </div>
              {typeof pending.detail === "string" ? (
                <div className="pt-note">
                  <img src={pending.danger ? "/guide/cori4.png" : "/guide/cori5.png"} alt="" />
                  <p>{pending.detail}</p>
                </div>
              ) : (
                pending.detail
              )}
              {pending.message &&
                (writing ? (
                  <div className="pt-message">
                    <label htmlFor="visit-note">{pending.message.label}</label>
                    <textarea
                      id="visit-note"
                      maxLength={1000}
                      rows={4}
                      value={note}
                      onChange={(e) => {
                        writeNote(e.target.value);
                        warn("");
                      }}
                      required={pending.message.required}
                      aria-describedby="pt-shared-with"
                      autoComplete="off"
                    />
                    <small id="pt-shared-with">
                      Visível para sua psicóloga · {note.length}/1000
                    </small>
                  </div>
                ) : (
                  <div className="pt-review">
                    <strong>Mensagem para a psicóloga</strong>
                    <p>{note.trim()}</p>
                  </div>
                ))}
              {problem && <Failure message={problem} />}
              <button
                className={pending.danger ? "pt-danger" : "co-primary"}
                aria-busy={busy}
                disabled={busy || !online || (pending.message?.required && !note.trim())}
                onClick={() => {
                  if (writing && (pending.message?.required || note.trim())) {
                    reviewNote(true);
                    focusPage();
                    return;
                  }
                  void execute();
                }}
              >
                {writing && (pending.message?.required || note.trim())
                  ? "Revisar mensagem"
                  : pending.label}
              </button>
              <button
                disabled={busy}
                onClick={
                  review
                    ? () => {
                        reviewNote(false);
                        warn("");
                        focusPage();
                      }
                    : returnToEdit
                }
              >
                <Icon name="arrow-back-outline" />
                Voltar
              </button>
            </section>
          )}
          <div hidden={!!pending}>
            {!current ? (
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
                  <div className="pt-heading co-vista">
                    <Landscape scene={scene} key={scene} />
                    <h1 tabIndex={-1} aria-live="polite">
                      {title}
                    </h1>
                    {tab <= 1 &&
                      Intl.DateTimeFormat().resolvedOptions().timeZone !== current.timezone && (
                        <span className="pt-zone">
                          <Icon name="globe-outline" size={16} />
                          Horário de {zoneLabel(current.timezone)}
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
                  {tab <= 1 ? (
                    <Agenda
                      journal={(mood) => {
                        guide.pause();
                        setJournal({ mood });
                      }}
                      data={current}
                      ask={ask}
                      focus={target?.id}
                      back={() => choose(2)}
                      all={tab === 1}
                      openVisits={() => choose(1)}
                    />
                  ) : tab === 2 ? (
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
                          data-unread={!n.opened_at}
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
                      data={current}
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
              onClick={() => transitionContent(() => choose(i), body.current)}
            >
              <Icon name={icon} size={22} active={tab === i} />
              {title}
              {i === 2 && count > 0 && (
                <span
                  className="pt-dot"
                  aria-label={count === 1 ? "1 aviso por ler" : count + " avisos por ler"}
                />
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
