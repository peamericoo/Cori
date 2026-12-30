import { useEffect, useRef } from "react";
import { flight } from "./flight";
import { Mark } from "./ui.web";
import "./welcome.css";

const key = "cori.intro.v1";
export function firstVisit() {
  if (
    typeof window === "undefined" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return false;
  try {
    return !localStorage.getItem(key) && !sessionStorage.getItem("cori.pending");
  } catch {
    return false;
  }
}
export function Welcome({ close }: { close: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    try {
      localStorage.setItem(key, "seen");
    } catch {
      /* storage is optional */
    }
    const render = canvas.current && flight(canvas.current);
    if (!render) {
      close();
      return;
    }
    const start = performance.now();
    let id = 0,
      last = -100;
    const paint = (t: number) => {
      if (t - start >= 2750) {
        close();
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
  }, [close]);
  return (
    <div className="co co-welcome">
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
      <button type="button" onClick={close}>
        Pular
      </button>
    </div>
  );
}
