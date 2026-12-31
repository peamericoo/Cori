import { useLayoutEffect, useRef } from "react";
import { durationMs } from "./MotionTiming.web";
import { decodeImage } from "./decodeImage.web";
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

function parallax(el: HTMLElement, tilt: boolean) {
  const panel = el.closest<HTMLElement>(
    "dialog,.co-journey>form,.co-login,main,.pt-scroll,.co-office aside",
  );
  if (!panel) return;
  const clamp = (x: number) => Math.max(-1, Math.min(1, x));
  let frame = 0,
    x = 0,
    y = 0;
  let origin: { beta: number; gamma: number } | undefined;
  let point: PointerEvent | undefined;
  const paint = () => {
    frame = 0;
    if (point) {
      const rect = panel.getBoundingClientRect();
      if (rect.width && rect.height) {
        x = clamp(1 - (2 * (point.clientX - rect.left)) / rect.width);
        y = clamp(1 - (2 * (point.clientY - rect.top)) / rect.height);
      }
      point = undefined;
    }
    // Rubber-band scrolling in Safari can produce negative scrollTop values.
    const scroll = Math.max(0, Math.min(13, panel.scrollTop * 0.075));
    el.style.setProperty("--dx", x * 7 + "px");
    el.style.setProperty("--dy", y * 5 + scroll + "px");
  };
  const refresh = () => {
    if (!frame) frame = requestAnimationFrame(paint);
  };
  const orient = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return;
    point = undefined;
    origin ??= { beta: e.beta, gamma: e.gamma };
    x = clamp((origin.gamma - e.gamma) / 19);
    y = clamp((origin.beta - e.beta) / 19);
    refresh();
  };
  const pointer = (e: PointerEvent) => {
    if (origin || e.pointerType === "touch") return;
    point = e;
    refresh();
  };
  const reset = () => {
    origin = point = undefined;
    x = y = 0;
    refresh();
  };
  refresh();
  // iOS can withhold events. Do not ask for additional access or block the page.
  if (tilt && window.isSecureContext) window.addEventListener("deviceorientation", orient);
  window.addEventListener("orientationchange", reset);
  panel.addEventListener("scroll", refresh, { passive: true });
  panel.addEventListener("pointermove", pointer, { passive: true });
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("deviceorientation", orient);
    window.removeEventListener("orientationchange", reset);
    panel.removeEventListener("scroll", refresh);
    panel.removeEventListener("pointermove", pointer);
    el.style.removeProperty("--dx");
    el.style.removeProperty("--dy");
  };
}

export function Landscape({
  tilt = true,
  compact,
  priority,
  scene,
  overview,
  still,
}: {
  overview?: boolean;
  scene?: Scene;
  tilt?: boolean;
  compact?: boolean;
  priority?: boolean;
  still?: boolean;
}) {
  const node = useRef<HTMLSpanElement>(null);
  const depth = useRef<HTMLSpanElement>(null);
  const gallery = scene === "tools" ? portraits : scene || (compact && !priority) ? views : covers;

  // The empty depth node belongs to this controller. Keep the exact decoded
  // elements through composition, including while the viewport changes shape.
  useLayoutEffect(() => {
    const container = node.current!;
    const layer = depth.current!;
    const section = scene || (overview ? "overview" : undefined);
    const last = section && lastShown.get(section);
    let view =
      typeof last === "number"
        ? (last + 1) % gallery.length
        : scene
          ? firstScene[scene] - 1
          : gallery === covers
            ? 0
            : (cursor++ * 7) % views.length;
    const desktop = overview ? matchMedia("(min-width: 851px)") : null;
    const sources = () => (desktop?.matches ? horizons : gallery);
    const reduce = matchMedia(motion);
    let visible = true;
    let disposed = false;
    const active = () => !disposed && visible && !document.hidden;
    const rotates = () => !still && !reduce.matches && active();
    let current: HTMLImageElement | undefined;
    let pending: HTMLImageElement | undefined;
    let fade: Animation | undefined;
    let redirect: (() => void) | undefined;
    let clock = 0,
      deadline = 0;
    let stopParallax: (() => void) | undefined;
    const next = (index: number) => (index + 1) % gallery.length;

    function discard() {
      clearTimeout(clock);
      pending?.remove();
      pending?.removeAttribute("src");
      pending = undefined;
    }

    function prepare(index: number, wait = 0, retry = true) {
      const name = sources()[index];
      const image = new Image();
      pending = image;
      image.alt = "";
      image.fetchPriority = wait ? "low" : priority ? "high" : "auto";
      image.decoding = "async";
      image.src = url(name);
      if (!wait) {
        image.style.opacity = "0";
        layer.prepend(image);
      }
      const decoded = decodeImage(image);
      const advance = async () => {
        const ready = await decoded;
        if (image !== pending || name !== sources()[index] || !active()) return;
        pending = undefined;
        if (!ready) {
          image.remove();
          // One immediate alternate on first paint, then at most one request
          // per rotation. A failed download never evicts a usable photo.
          let alternate = next(index);
          if (current && alternate === view) alternate = next(alternate);
          if (!current && retry && !still) prepare(alternate, 0, false);
          else if (rotates()) prepare(alternate, interval, false);
          return;
        }

        const previous = current;
        const previousName = container.dataset.view;
        const responsive = previous && view === index;
        current = image;
        view = index;
        if (section) lastShown.set(section, view);
        deadline = performance.now() + interval;
        container.dataset.view = name;
        image.style.removeProperty("opacity");
        if (image.parentElement !== layer) layer.prepend(image);
        if (reduce.matches || !image.animate) {
          previous?.remove();
          schedule();
          return;
        }
        const style = getComputedStyle(container);
        const animation = image.animate([{ opacity: 0 }, { opacity: 1 }], {
          id: "cori-photo",
          duration: durationMs(style.getPropertyValue(previous ? "--co-image" : "--co-nav")),
          easing:
            style.getPropertyValue(previous ? "--co-ease-image" : "--co-ease").trim() || "ease",
          fill: "both",
        });
        fade = animation;
        // If rotation of the device reverses before the responsive swap
        // finishes, both matching images are still here. Retrace the same fade.
        let returning = false;
        if (responsive && animation.updatePlaybackRate) {
          redirect = () => {
            const reverse = sources()[index] === previousName;
            if (reverse === returning) return;
            returning = reverse;
            animation.updatePlaybackRate(reverse ? -1 : 1);
          };
        }
        const finish = () => {
          if (fade !== animation) return;
          fade = undefined;
          redirect = undefined;
          animation.oncancel = animation.onfinish = null;
          animation.cancel();
          if (returning && previous) {
            current = previous;
            container.dataset.view = previousName;
            image.remove();
          } else previous?.remove();
          schedule();
        };
        animation.onfinish = animation.oncancel = finish;
      };
      // Only the six-second rotation owns a clock. A slow download resolves
      // exactly once even when it takes longer than a complete interval.
      if (wait) clock = window.setTimeout(advance, wait);
      else void advance();
    }

    function schedule() {
      if (fade || !active()) return;
      if (!current || container.dataset.view !== sources()[view]) prepare(view);
      else if (rotates()) prepare(next(view), Math.max(0, deadline - performance.now()));
    }
    function refresh() {
      discard();
      stopParallax?.();
      stopParallax = rotates() ? parallax(container, tilt) : undefined;
      deadline = performance.now() + interval;
      if (fade && !rotates()) fade.finish();
      else redirect?.();
      schedule();
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (disposed || entry.isIntersecting === visible) return;
      visible = entry.isIntersecting;
      refresh();
    });
    observer.observe(container);
    desktop?.addEventListener("change", refresh);
    reduce.addEventListener("change", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      disposed = true;
      discard();
      const activeFade = fade;
      fade = undefined;
      activeFade?.cancel();
      stopParallax?.();
      observer.disconnect();
      desktop?.removeEventListener("change", refresh);
      reduce.removeEventListener("change", refresh);
      document.removeEventListener("visibilitychange", refresh);
      layer.replaceChildren();
    };
  }, [gallery, overview, priority, scene, still, tilt]);

  return (
    <span
      aria-hidden="true"
      ref={node}
      className={"co-greece" + (compact ? " co-panorama" : "")}
      data-scene={scene}
    >
      <span className="co-depth" ref={depth} />
    </span>
  );
}
