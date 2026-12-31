import { Landscape } from "../office/Landscape.web";
import { cue } from "../sounds/cues";
import { Icon } from "../../shared/ui/Icon.web";
import { cancelNavigation, MotionLayout, Presence, transitionContent } from "./Motion.web";
import { useRouter } from "expo-router";
import {
  useSyncExternalStore,
  useCallback,
  useEffect,
  useRef,
  useState,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  type Ref,
  type ReactNode,
} from "react";
import { useAuthStore } from "../auth/hooks/useAuthStore";
import { authStore } from "../auth/store/authStore";
import { useNotificationsStore } from "../notifications/hooks/useNotificationsStore";
import { useRealtimeStore } from "../realtime/hooks/useRealtimeStore";
import { appearance } from "./appearance";
import "./office.css";
import "./surface.css";
import "./patterns.css";
import "./patternStore.web";

export { Icon };
export type { IconName } from "../../shared/ui/animateIcons";
export function Mark() {
  return (
    <span className="co-mark">
      <svg
        className="co-emblem"
        width="38"
        height="38"
        viewBox="0 0 40 40"
        aria-hidden="true"
        fill="none"
      >
        <path
          d="M3 6Q10 6 15 9Q20 7 25 9Q30 6 37 6L35 15Q39 34 20 37Q1 34 5 15Z"
          fill="currentColor"
        />
        <path
          d="M20 19C21 8 33 9 33 19S25 30 20 32Q7 29 7 19C7 9 19 8 20 19Z"
          fill="var(--owl-face,#fff5df)"
        />
        <path
          d="M10.6 18.6Q13.6 22.4 16.8 18.6M23.2 18.6Q26.4 22.4 29.4 18.6"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
        />
        <path d="M17 23L20 21L23 23L20 27Z" fill="#c26c34" />
        <path d="M20 8Q19 1 27 1Q27 7 20 8Z" fill="currentColor" />
      </svg>
      Cori
    </span>
  );
}
export function ThemeSwitch() {
  const { dark } = useSyncExternalStore(appearance.listen, appearance.read, appearance.read);
  return (
    <button
      type="button"
      className="co-quiet co-theme"
      aria-label={dark ? "Usar tema claro" : "Usar tema escuro"}
      onClick={() => appearance.change(dark ? "light" : "dark")}
    >
      <Icon name={dark ? "sunny-outline" : "moon-outline"} />
    </button>
  );
}
type DialogProps = {
  ref?: Ref<HTMLDialogElement>;
  inert?: boolean;
  "data-closing"?: boolean;
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
};
export function Dialog(props: DialogProps) {
  const [visible, setVisible] = useState(true);
  // Save-driven dialogs already have an owning Presence. A standalone dialog
  // needs one too. In both cases showModal must precede backdrop preparation.
  if (props.ref) return <NativeDialog {...props} />;
  return (
    <Presence mode="panel" show={visible} onExit={props.close}>
      <NativeDialog {...props} close={() => setVisible(false)} />
    </Presence>
  );
}
function NativeDialog({ title, close, children, busy, ref, ...state }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useImperativeHandle(ref, () => dialog.current!, []);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  function dismiss() {
    if (!busy && !state.inert) close();
  }
  return (
    <dialog
      {...state}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      aria-labelledby={titleId}
    >
      <Landscape compact />
      <header>
        <h1 id={titleId}>{title}</h1>
        <button
          type="button"
          className="co-quiet"
          disabled={busy}
          onClick={dismiss}
          aria-label="Fechar"
        >
          <Icon name="close-outline" size={26} />
        </button>
      </header>
      <MotionLayout>{children}</MotionLayout>
    </dialog>
  );
}
export function Go({
  path,
  children,
  className = "",
  current = false,
}: {
  path: string;
  children: ReactNode;
  className?: string;
  current?: boolean;
}) {
  const router = useRouter();
  return (
    <a
      href={path}
      className={className}
      aria-current={current ? "page" : undefined}
      onClick={(e) => {
        if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
        e.preventDefault();
        if (current) return cancelNavigation();
        transitionContent(() => router.push(path));
      }}
    >
      {children}
    </a>
  );
}
export function Failure({ message, again }: { message: string; again?: () => void }) {
  return (
    <div className="co-error" role="alert">
      {message}{" "}
      {again && (
        <button type="button" onClick={again}>
          Tentar novamente
        </button>
      )}
    </div>
  );
}
export function feedback(err: unknown, token?: string) {
  const code = (err as { statusCode?: number })?.statusCode;
  if (code === 401) {
    if (token) authStore.actions.invalidate(token);
    return "Não foi possível validar o acesso. Confira sua sessão.";
  }
  if (code === 409)
    return "Esse horário está ocupado ou o registro mudou. Confira a agenda atualizada e tente novamente.";
  if (code === 422 || code === 400)
    return "Confira os dados, o período e as regras do consultório.";
  if (code === 403) return "Seu perfil não tem permissão para esta ação.";
  if (code === 429) return "Muitas tentativas. Aguarde um momento.";
  if (!navigator.onLine) return "Confira os dados antes de repetir a ação.";
  return "Não foi possível concluir. Confira os dados e tente novamente.";
}

export function useToken() {
  return useAuthStore((s) => s.tokens?.accessToken ?? "");
}

// Only complete, unfiltered lists are eligible. No credentials or patient records go to disk.
type ResourceName = "directory" | "finance" | "triage";
const snapshots = new Map<ResourceName, { at: number; data: unknown }>();
let session = authStore.getState().tokens;
authStore.subscribe(() => {
  const next = authStore.getState().tokens;
  if (session !== next) snapshots.clear();
  session = next;
});

// Events invalidate a snapshot. The authenticated API is always authoritative.
// Ignore responses to superseded requests, even after reconnect or logout.
export function useResource<T>(load: () => Promise<T>, live = true, name?: ResourceName) {
  const [data, setData] = useState<T | undefined>(() => {
    const snapshot = name && snapshots.get(name);
    if (snapshot && session && Date.now() - snapshot.at < 60000) return snapshot.data as T;
    return undefined;
  });
  const owner = session;
  const latest = useRef(data);
  const version = useRef(0);
  const update = useCallback(
    (edit: (previous: T | undefined) => T | undefined) => {
      if (!owner || session !== owner) return;
      const next = edit(latest.current);
      if (next === latest.current) return;
      version.current++;
      latest.current = next;
      if (name) {
        if (session && next !== undefined) snapshots.set(name, { at: Date.now(), data: next });
        else snapshots.delete(name);
      }
      setData(next);
    },
    [name, owner],
  );
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision((n) => n + 1), []);
  const liveEvent = useNotificationsStore((s) => (live ? s.items[0]?.id : undefined));
  const availabilityRevision = useRealtimeStore((s) => (live ? s.availabilityRevision : 0));
  const financeRevision = useRealtimeStore((s) =>
    live && (name === "finance" || !name) ? s.financeRevision : 0,
  );
  const connection = useRealtimeStore((s) => (live ? s.lastConnectedAt : null));
  useEffect(() => {
    let obsolete = false;
    const generation = version.current;
    const token = authStore.getState().tokens?.accessToken;
    setError("");
    load().then(
      (result) => {
        if (
          obsolete ||
          generation !== version.current ||
          token !== authStore.getState().tokens?.accessToken
        )
          return;
        if (name && token) snapshots.set(name, { at: Date.now(), data: result });
        latest.current = result;
        setData(result);
      },
      (failure) => {
        if (
          obsolete ||
          generation !== version.current ||
          token !== authStore.getState().tokens?.accessToken
        )
          return;
        if (name) {
          snapshots.delete(name);
          latest.current = undefined;
          setData(undefined);
        }
        setError(feedback(failure, token));
      },
    );
    return () => {
      obsolete = true;
    };
  }, [load, revision, liveEvent, connection, availabilityRevision, financeRevision, name]);
  useEffect(() => {
    if (!live) return;
    const refresh = () => {
      if (!document.hidden && navigator.onLine) retry();
    };
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    let timer: ReturnType<typeof setInterval> | undefined;
    function schedule() {
      clearInterval(timer);
      if (!document.hidden && navigator.onLine) timer = setInterval(refresh, 60000);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    window.addEventListener("offline", schedule);
    return () => {
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("online", schedule);
      window.removeEventListener("offline", schedule);
      clearInterval(timer);
    };
  }, [live, retry]);
  return { data, error, retry, update };
}
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const pending = useRef(false);
  async function run(action: () => Promise<void>, message = "Alterações salvas.") {
    if (pending.current) return;
    pending.current = true;
    const token = authStore.getState().tokens?.accessToken;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await action();
      setSuccess(message);
      if (message && token === authStore.getState().tokens?.accessToken) void cue("saved");
    } catch (err) {
      setError(feedback(err, token));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return {
    busy,
    run,
    reset() {
      setError("");
      setSuccess("");
    },
    notice: (
      <Presence mode="expand" show={!!(error || success)}>
        {error ? (
          <div role="alert" className="co-error">
            {error}
          </div>
        ) : success ? (
          <p role="status" className="co-success">
            <Icon name="checkmark-circle-outline" />
            {success}
          </p>
        ) : null}
      </Presence>
    ),
  };
}
