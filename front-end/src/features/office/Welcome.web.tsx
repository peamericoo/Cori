import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flight } from "./flight";
import { Presence, reducedMotion } from "./Motion.web";
import { Mark } from "./ui.web";
import "./welcome.css";

function shouldPlay() {
  if (typeof window === "undefined" || reducedMotion()) return false;
  try {
    return !sessionStorage.getItem("cori.pending");
  } catch {
    return true;
  }
}

// Boot once per document and on resuming an installed PWA. Ordinary route changes and
// notification handoffs should never replay the introduction or reset the active page.
export function Launch() {
  const [show, play] = useState(
    () => shouldPlay() && ["/", "/entrar", "/psicologo/login"].includes(location.pathname),
  );
  const close = useCallback(() => play(false), []);
  useEffect(() => {
    const visibility = () => {
      const installed =
        matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone;
      if (document.hidden) close();
      else if (installed && shouldPlay()) play(true);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted && shouldPlay()) play(true);
    };
    const replay = () => {
      if (!reducedMotion()) play(true);
    };
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => {
      if (preference.matches) close();
    };
    preference.addEventListener("change", stop);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pageshow", restore);
    window.addEventListener("cori:pending", close);
    window.addEventListener("cori:replay", replay);
    return () => {
      preference.removeEventListener("change", stop);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("cori:pending", close);
      window.removeEventListener("cori:replay", replay);
    };
  }, [close]);
  return show ? <Welcome close={close} /> : null;
}

function Welcome({ close }: { close: () => void }) {
  const [visible, setVisible] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!visible) return;
    const render = canvas.current && flight(canvas.current);
    if (!render) {
      close();
      return;
    }
    const start = performance.now();
    let id = 0,
      last = -100;
    const paint = (t: number) => {
      if (t - start >= 2510) {
        setVisible(false);
        return;
      }
      if (t - last > 28) {
        render(t - start);
        last = t;
      }
      id = requestAnimationFrame(paint);
    };
    paint(start);
    return () => cancelAnimationFrame(id);
  }, [close, visible]);
  return (
    <Presence show={visible} mode="fade" onExit={close}>
      <dialog
        ref={dialog}
        className="co co-welcome"
        aria-label="Abertura da Cori"
        onCancel={(event) => {
          event.preventDefault();
          setVisible(false);
        }}
      >
        <div className="co-sunrise">
          <Mark />
          <canvas
            width="572"
            height="572"
            ref={canvas}
            aria-label="A Cori chega e acena"
            role="img"
          />
        </div>
        <button type="button" onClick={() => setVisible(false)}>
          Pular
        </button>
      </dialog>
    </Presence>
  );
}
