import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Landscape } from "./Landscape.web";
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
  const [show, play] = useState<"cold" | "replay" | false>(
    () =>
      shouldPlay() && ["/", "/entrar", "/psicologo/login"].includes(location.pathname) && "cold",
  );
  const close = useCallback(() => play(false), []);
  useEffect(() => {
    const visibility = () => {
      const installed =
        matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone;
      if (document.hidden) close();
      else if (installed && shouldPlay()) play("replay");
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted && shouldPlay()) play("replay");
    };
    const replay = () => {
      if (!reducedMotion()) play("replay");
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
  return show ? <Welcome close={close} replay={show === "replay"} /> : null;
}

function Welcome({ close, replay }: { close: () => void; replay: boolean }) {
  const [visible, setVisible] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    if (!visible) return;
    const render = canvas.current && flight(canvas.current);
    if (!render) {
      close();
      return;
    }
    // Paint the initial silhouette in the same commit as the dialog. Drive
    // motion by elapsed time so slow devices never have to render a backlog.
    render(0);
    const start = performance.now();
    let id = requestAnimationFrame(paint);
    function paint(t: number) {
      const elapsed = t - start;
      if (elapsed >= 2500) {
        setVisible(false);
        return;
      }
      if (elapsed > 0) render?.(elapsed);
      id = requestAnimationFrame(paint);
    }
    return () => cancelAnimationFrame(id);
  }, [close, visible]);
  return (
    <Presence initial={replay} show={visible} mode="fade" onExit={close}>
      <dialog
        ref={dialog}
        className="co co-welcome"
        aria-label="Abertura da Cori"
        onCancel={(event) => {
          event.preventDefault();
          setVisible(false);
        }}
      >
        <Landscape priority still />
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
