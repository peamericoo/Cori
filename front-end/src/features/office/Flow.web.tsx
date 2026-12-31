import { Landscape } from "../office/Landscape.web";
import {
  Children,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { MotionLayout, Presence } from "./Motion.web";
import { Icon, Mark } from "./ui.web";
import { owlCall } from "../sounds/owl";
import { readSound, switchSound, subscribeSound } from "../sounds/cues";
import { useSyncExternalStore } from "react";
import "./flow.css";

// Expo Web already uses react-dom. Keep the web-only portal outside transformed route containers.
import { createPortal } from "react-dom";

export function OwlButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={active}
      aria-label={label}
      title={label}
      className="co-owl-button"
      onClick={onClick}
    >
      <img src="/guide/cori0.png" alt="" />
    </button>
  );
}

export function OwlVoice() {
  const sound = useSyncExternalStore(subscribeSound, readSound, readSound);
  return (
    <button
      type="button"
      className="co-quiet"
      aria-label={sound.enabled ? "Silenciar a Cori" : "Ouvir a Cori"}
      onClick={() => {
        switchSound(!sound.enabled);
        if (!sound.enabled) void owlCall();
      }}
    >
      <Icon name={sound.enabled ? "volume-high-outline" : "volume-mute-outline"} size={21} />
    </button>
  );
}

export function Info({ label, children }: { label: string; children: ReactNode }) {
  const control = useRef<HTMLSpanElement>(null);
  const speech = useRef<HTMLDivElement>(null);
  const [index, move] = useState(-1);
  const paragraphs = Children.toArray(children);
  const lines =
    paragraphs.length === 1 && typeof paragraphs[0] === "string"
      ? paragraphs[0].split(/\n+|(?<=[.!?])\s+(?=[A-ZÀ-Ú])/u).filter(Boolean)
      : [children];
  const close = () => {
    move(-1);
    control.current?.querySelector("button")?.focus({ preventScroll: true });
  };
  const open = index >= 0;
  useEffect(() => {
    if (!open) return;
    speech.current?.focus({ preventScroll: true });
    function dismiss(e: Event) {
      if (
        e.target instanceof Node &&
        !speech.current?.contains(e.target) &&
        !control.current?.contains(e.target)
      )
        move(-1);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    }
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);
  return (
    <span className="co-info" ref={control} onClick={(e) => e.stopPropagation()}>
      <OwlButton
        label={"Cori · " + label}
        active={open}
        onClick={() => {
          if (open) close();
          else {
            move(0);
            void owlCall();
          }
        }}
      />
      {typeof document !== "undefined" &&
        createPortal(
          <Presence show={open} mode="panel">
            {open && (
              <div
                className="co co-help"
                role="region"
                aria-label={"Cori · " + label}
                ref={speech}
                tabIndex={-1}
              >
                <img alt="" src={"/guide/cori" + [0, 2, 1, 6][index % 4] + ".png"} />
                <div aria-live="polite" aria-atomic="true" className="co-says">
                  <MotionLayout>
                    <span key={index}>{lines[index]}</span>
                  </MotionLayout>
                </div>
                <div className="co-help-actions">
                  <OwlVoice />
                  {index > 0 && (
                    <button
                      type="button"
                      aria-label="Voltar na explicação"
                      className="co-quiet"
                      onClick={() => move(index - 1)}
                    >
                      <Icon name="arrow-back-outline" />
                    </button>
                  )}
                  {index < lines.length - 1 && (
                    <button className="co-quiet" type="button" onClick={close}>
                      Pular
                    </button>
                  )}
                  <button
                    type="button"
                    className="co-primary"
                    onClick={() => (index === lines.length - 1 ? close() : move(index + 1))}
                  >
                    {index < lines.length - 1 ? "Avançar" : "Entendi"}
                  </button>
                </div>
              </div>
            )}
          </Presence>,
          control.current?.closest("dialog") ?? document.body,
        )}
    </span>
  );
}

type Step = {
  title: string;
  body: ReactNode | ((values: FormData) => ReactNode);
  help?: ReactNode;
  validate?: (form: HTMLFormElement) => string | undefined;
};
type Props = {
  steps: Step[];
  onSubmit: (e: FormEvent<HTMLFormElement>, dismiss: (done: () => void) => void) => void;
  submitLabel: string;
  busy?: boolean;
  notice?: ReactNode;
  onClose?: () => void;
};
export function Review({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="co-recap">
      {rows.map(([label, value], i) => (
        <div key={i}>
          <dt>{label}</dt>
          <dd>{value || value === 0 ? value : "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function StepForm({ steps, onSubmit, submitLabel, busy, notice, onClose }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  // Keep the action row inside the visual viewport when the iOS keyboard pans the page.
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const layer = form.current?.parentElement;
    if (!viewport || !layer) return;
    const measure = () => {
      if (viewport.scale !== 1) return;
      layer.style.setProperty("--usable", viewport.height + "px");
      layer.style.setProperty("--pan", viewport.offsetTop + "px");
      layer.classList.toggle("co-short", viewport.height < 510);
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, []);
  const id = useId();
  const [position, setPosition] = useState(0);
  const [backwards, reverse] = useState<boolean>();
  const [values, save] = useState(() => new FormData());
  const [issue, warn] = useState("");
  const [discard, ask] = useState(false);
  const [leaving, leaveForm] = useState(false);
  const afterSave = useRef<(() => void) | undefined>(undefined);
  // The request completes normally. Only defer the owner's visual teardown.
  function dismiss(done: () => void) {
    afterSave.current = done;
    leaveForm(true);
  }
  const edited = useRef(false);
  const current = Math.min(position, steps.length - 1);
  const final = current === steps.length - 1;
  const step = steps[current];
  useLayoutEffect(() => {
    const origin = document.activeElement;
    const root = document.getElementById("root");
    const wasInert = root?.hasAttribute("inert");
    root?.setAttribute("inert", "");
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      if (!wasInert) root?.removeAttribute("inert");
      document.body.style.overflow = previous;
      if (origin instanceof HTMLElement && origin.isConnected)
        origin.focus({ preventScroll: true });
    };
  }, []);
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
    scroll.current?.scrollTo(0, 0);
  }, [current, discard]);
  function reviewDiscard(discarding: boolean) {
    reverse(!discarding);
    ask(discarding);
  }
  function leave() {
    if (!busy && onClose) {
      if (edited.current) reviewDiscard(true);
      else leaveForm(true);
    }
  }
  function move(to: number) {
    if (!form.current || busy) return;
    warn("");
    // Keep controls mounted for FormData and native validity. Never capture a
    // view-transition bitmap of a form, especially during access recovery.
    save(new FormData(form.current));
    reverse(to < current);
    setPosition(to);
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || discard) return;
    const element = e.currentTarget;
    const fields = element.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >("[data-step]:not([hidden]) :is(input,select,textarea)");
    for (const field of Array.from(fields)) {
      if (!field.reportValidity()) return;
    }
    const reason = step.validate?.(element);
    if (reason) {
      warn(reason);
      return;
    }
    if (!final) {
      move(current + 1);
      return;
    }
    warn("");
    onSubmit(e, dismiss);
  }
  if (!step) return null;
  return createPortal(
    <Presence show={!leaving} mode="panel" onExit={() => (afterSave.current ?? onClose)?.()}>
      <div
        className="co co-journey"
        onKeyDown={(e) => {
          if (e.key === "Escape" && !busy) {
            e.preventDefault();
            if (discard) reviewDiscard(false);
            else leave();
          }
        }}
      >
        <form
          ref={form}
          aria-labelledby={id}
          noValidate
          onChange={() => {
            edited.current = true;
            warn("");
          }}
          onSubmit={submit}
        >
          <div className="co-journey-top">
            <Mark />
            {!discard && (
              <span aria-label={`Etapa ${current + 1} de ${steps.length}`}>
                {current + 1} / {steps.length}
              </span>
            )}
            {onClose && !discard && (
              <button
                type="button"
                aria-label="Fechar"
                className="co-quiet"
                disabled={busy}
                onClick={leave}
              >
                <Icon name="close-outline" size={26} />
              </button>
            )}
          </div>
          <div className="co-progress" aria-hidden="true">
            {steps.map((_, i) => (
              <i key={i} data-done={current >= i} />
            ))}
          </div>
          <div className="co-question" ref={scroll} data-backwards={backwards}>
            <div className="co-question-title co-vista">
              <Landscape compact />
              <h1 key={discard ? "discard" : current} id={id} tabIndex={-1} ref={heading}>
                {discard ? "Descartar as alterações?" : step.title}
              </h1>
            </div>
            {steps.map(({ body }, i) => (
              <div className="co-answer" data-step={i} key={i} hidden={discard || i !== current}>
                {typeof body === "function" ? (i === current ? body(values) : null) : body}
              </div>
            ))}
            <Presence show={!discard && !!issue} mode="expand">
              <div role="alert" className="co-error">
                {issue}
              </div>
            </Presence>
            {!discard && notice}
          </div>
          <div className="co-flow-actions">
            {!discard && (
              <Info key={current} label={step.title}>
                {step.help ??
                  (final
                    ? "Confira os dados. Para mudar algo, volte uma etapa."
                    : "Preencha esta etapa e toque em Continuar. Você pode voltar e ajustar os dados antes de enviar.")}
              </Info>
            )}
            {discard ? (
              <>
                <button className="co-primary" type="button" onClick={() => reviewDiscard(false)}>
                  Continuar edição
                </button>
                <button type="button" className="danger" onClick={() => leaveForm(true)}>
                  <Icon name="trash-outline" size={17} />
                  Descartar
                </button>
              </>
            ) : (
              <>
                <div className="co-back-slot" inert={current === 0}>
                  <div>
                    <button
                      disabled={busy || current === 0}
                      className="co-back"
                      aria-label="Voltar"
                      type="button"
                      onClick={() => move(current - 1)}
                    >
                      <Icon name="arrow-back-outline" size={17} />
                      <span>Voltar</span>
                    </button>
                  </div>
                </div>
                <button
                  key={current}
                  type="submit"
                  disabled={busy}
                  aria-busy={busy}
                  className="co-primary"
                >
                  {final ? submitLabel : "Continuar"}
                  <Icon
                    name={
                      busy ? "time-outline" : final ? "checkmark-outline" : "arrow-forward-outline"
                    }
                    size={19}
                  />
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    </Presence>,
    document.body,
  );
}
