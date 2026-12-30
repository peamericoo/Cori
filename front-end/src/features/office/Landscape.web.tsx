import { useEffect, useRef, useState } from "react";
import "./landscape.css";
const motion = "(prefers-reduced-motion: reduce)";
let cursor = 0;
function initialView() {
  const current = cursor;
  cursor = (cursor + 7) % 30;
  return current;
}

export function Landscape({
  tilt,
  compact,
  priority,
}: {
  tilt?: boolean;
  compact?: boolean;
  priority?: boolean;
}) {
  const node = useRef<HTMLSpanElement>(null);
  const [view, change] = useState(initialView);
  const [previous, setPrevious] = useState(view);
  const [reduce, setReduce] = useState(() => matchMedia(motion).matches);
  const [paused, pause] = useState(false);
  const [sensor, enable] = useState<"off" | "on" | "denied">("off");
  const [active, setActive] = useState(true);
  const orientation = window.DeviceOrientationEvent as
    | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> })
    | undefined;
  const canTilt = tilt && !reduce && !!orientation && window.isSecureContext;
  useEffect(() => {
    const el = node.current;
    if (!el) return;
    const query = matchMedia(motion);
    const update = () => {
      setReduce(query.matches);
      if (query.matches) enable("off");
    };
    const visibility = () => setActive(!document.hidden && el.getBoundingClientRect().height > 0);
    const observer = new IntersectionObserver(([entry]) =>
      setActive(entry.isIntersecting && !document.hidden),
    );
    observer.observe(el);
    document.addEventListener("visibilitychange", visibility);
    query.addEventListener("change", update);
    return () => {
      observer.disconnect();
      query.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  useEffect(() => {
    if (paused || reduce || !active) return;
    const timer = setInterval(() => change((v) => (v + 1) % 30), 24000);
    return () => clearInterval(timer);
  }, [paused, reduce, active]);
  useEffect(() => {
    const el = node.current;
    const panel = el?.closest<HTMLElement>(
      "dialog,.co-journey>form,.co-login,main,.pt-scroll,.co-office aside",
    );
    if (!el || reduce || !active || !panel) return;
    const clamp = (x: number) => Math.max(-1, Math.min(1, x));
    let frame = 0,
      x = 0,
      y = 0;
    let origin: { beta: number; gamma: number } | undefined;
    const paint = () => {
      frame = 0;
      el.style.setProperty("--dx", x * 7 + "px");
      el.style.setProperty("--dy", y * 5 + Math.min(13, panel.scrollTop * 0.075) + "px");
    };
    const refresh = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const orient = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      origin ??= { beta: e.beta, gamma: e.gamma };
      x = clamp((origin.gamma - e.gamma) / 19);
      y = clamp((origin.beta - e.beta) / 19);
      refresh();
    };
    const pointer = (e: PointerEvent) => {
      if (sensor === "on" || e.pointerType === "touch") return;
      const rect = panel.getBoundingClientRect();
      x = clamp(1 - (2 * (e.clientX - rect.left)) / rect.width);
      y = clamp(1 - (2 * (e.clientY - rect.top)) / rect.height);
      refresh();
    };
    refresh();
    if (sensor === "on") window.addEventListener("deviceorientation", orient);
    panel.addEventListener("scroll", refresh, { passive: true });
    panel.addEventListener("pointermove", pointer, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("deviceorientation", orient);
      panel.removeEventListener("scroll", refresh);
      panel.removeEventListener("pointermove", pointer);
      el.style.removeProperty("--dx");
      el.style.removeProperty("--dy");
    };
  }, [sensor, reduce, active]);
  useEffect(() => {
    const timer = setTimeout(() => setPrevious(view), 1150);
    return () => clearTimeout(timer);
  }, [view]);
  async function toggleTilt() {
    if (!canTilt || !orientation) return;
    if (sensor === "on") {
      enable("off");
      return;
    }
    try {
      if (orientation.requestPermission && (await orientation.requestPermission()) !== "granted") {
        enable("denied");
        return;
      }
      enable("on");
    } catch {
      enable("denied");
    }
  }
  return (
    <span ref={node} className={"co-greece" + (compact ? " co-panorama" : "")} data-view={view}>
      <span className="co-depth">
        <img
          alt=""
          fetchPriority={priority ? "high" : "auto"}
          src={"/greece/" + (view + 1) + ".webp"}
        />
        {previous !== view && !reduce && (
          <img
            alt=""
            className="co-dissolve"
            key={view}
            src={"/greece/" + (previous + 1) + ".webp"}
          />
        )}
      </span>
      <span className="co-photo-actions">
        {canTilt && (
          <button
            type="button"
            onClick={toggleTilt}
            aria-pressed={sensor === "on"}
            aria-label={sensor === "on" ? "Desativar inclinação" : "Ativar inclinação do celular"}
          >
            <svg
              width="21"
              height="21"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              aria-hidden="true"
            >
              <rect x="7" y="3" width="10" height="18" rx="2.5" transform="rotate(21 12 12)" />
              <path d="M3 10Q3 6 7 4m14 10q0 4-4 6" />
            </svg>
          </button>
        )}
        {!reduce && (
          <button
            type="button"
            onClick={() => pause(!paused)}
            aria-label={paused ? "Retomar paisagens" : "Pausar paisagens"}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
              <path d={paused ? "M5 3 15 9 5 15Z" : "M4 3h3v12H4zm7 0h3v12h-3z"} />
            </svg>
          </button>
        )}
        <button type="button" onClick={() => change((view + 1) % 30)} aria-label="Próxima paisagem">
          <svg
            width="18"
            height="18"
            viewBox="0 0 18 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="m6 3 6 6-6 6" />
          </svg>
        </button>
      </span>
      {sensor === "denied" && (
        <span className="co-sensor-error" role="status">
          Inclinação indisponível.
        </span>
      )}
    </span>
  );
}
