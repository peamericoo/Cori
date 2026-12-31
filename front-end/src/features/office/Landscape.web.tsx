import { useEffect, useRef, useState } from "react";
import "./landscape.css";

const motion = "(prefers-reduced-motion: reduce)";
const covers = ["milos", "zakynthos", "vela"];
const portraits = Array.from({ length: 10 }, (_, i) => "menu-" + (i + 1));
const horizons = ["wide-1", "wide-2", "wide-3"];
const lastShown = new Map<string, number>();
const views = Array.from({ length: 30 }, (_, i) => String(i + 1));
// Opening frames put the focal point on the right, away from the title.
// A different offset for every section, then a full cycle across the 30 panoramas.
const firstScene = {
  agenda: 4,
  directory: 8,
  ledger: 27,
  hours: 16,
  practice: 26,
  access: 20,
  triage: 14,
  notifications: 18,
  welcome: 30,
  visits: 17,
  notices: 19,
  account: 12,
  response: 2,
  diary: 24,
  tools: 1,
} as const;
type Scene = keyof typeof firstScene;
const url = (name: string) => "/greece/" + name + ".webp";
const interval = 6000;
let cursor = 0;

export function Landscape({
  tilt = true,
  compact,
  priority,
  scene,
  overview,
}: {
  overview?: boolean;
  scene?: Scene;
  tilt?: boolean;
  compact?: boolean;
  priority?: boolean;
}) {
  const node = useRef<HTMLSpanElement>(null);
  const gallery = scene === "tools" ? portraits : scene || (compact && !priority) ? views : covers;
  const section = scene || (overview ? "overview" : undefined);
  const [view, change] = useState(() => {
    const last = section && lastShown.get(section);
    if (typeof last === "number") return (last + 1) % gallery.length;
    return scene ? firstScene[scene] - 1 : gallery === covers ? 0 : (cursor++ * 7) % views.length;
  });
  useEffect(() => {
    if (section) lastShown.set(section, view);
  }, [section, view]);
  const [desktop, setDesktop] = useState(
    () => !!overview && matchMedia("(min-width: 851px)").matches,
  );
  useEffect(() => {
    if (!overview) return;
    const query = matchMedia("(min-width: 851px)");
    const update = () => setDesktop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [overview]);
  const sources = overview && desktop ? horizons : gallery;
  const [previous, setPrevious] = useState(view);
  const [reduce, setReduce] = useState(() => matchMedia(motion).matches);
  const [active, setActive] = useState(true);
  useEffect(() => {
    const el = node.current;
    if (!el) return;
    const query = matchMedia(motion);
    const update = () => setReduce(query.matches);
    let visible = true;
    const visibility = () => setActive(visible && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      visibility();
    });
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
    if (reduce || !active) return;
    // Decode offscreen. Keep the current picture through slow connections and failed transfers.
    let cancelled = false;
    let next = (view + 1) % gallery.length;
    const image = new Image();
    image.fetchPriority = "low";
    const preload = () => {
      image.src = url(sources[next]);
      return image.decode().then(
        () => true,
        () => false,
      );
    };
    let decoded = preload();
    const timer = window.setInterval(async () => {
      if (!(await decoded)) {
        if (cancelled) return;
        next = (next + 1) % gallery.length;
        if (next === view) next = (next + 1) % gallery.length;
        decoded = preload();
        return;
      }
      if (cancelled) return;
      window.clearInterval(timer);
      setPrevious(view);
      change(next);
    }, interval);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [reduce, active, view, gallery, sources]);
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
      if (origin || e.pointerType === "touch") return;
      const rect = panel.getBoundingClientRect();
      x = clamp(1 - (2 * (e.clientX - rect.left)) / rect.width);
      y = clamp(1 - (2 * (e.clientY - rect.top)) / rect.height);
      refresh();
    };
    refresh();
    // iOS can withhold events. Do not ask for additional access or block the page.
    if (tilt && window.isSecureContext) window.addEventListener("deviceorientation", orient);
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
  }, [tilt, reduce, active]);
  useEffect(() => {
    if (previous === view) return;
    const timer = setTimeout(() => setPrevious(view), 950);
    return () => clearTimeout(timer);
  }, [view, previous]);
  return (
    <span
      aria-hidden="true"
      ref={node}
      className={"co-greece" + (compact ? " co-panorama" : "")}
      data-scene={scene}
      data-view={sources[view]}
    >
      <span className="co-depth">
        <img alt="" fetchPriority={priority ? "high" : "auto"} src={url(sources[view])} />
        {previous !== view && !reduce && (
          <img alt="" className="co-dissolve" key={view} src={url(sources[previous])} />
        )}
      </span>
    </span>
  );
}
