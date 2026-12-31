import { captureExit, cascade } from "./Cascade.web";
import {
  cloneElement,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type Ref,
} from "react";

// Expo may minify "245ms" to ".245s" in a production stylesheet.
export function durationMs(value: string) {
  const text = value.trim();
  const duration = parseFloat(text);
  return Number.isFinite(duration) ? duration * (text.endsWith("ms") ? 1 : 1000) : 200;
}

export function reducedMotion() {
  return typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Keep the last committed subtree until the exit finishes. Its parent may already have
// cleared a selection. Never read the new, empty selection to reconstruct the exit.
type MotionTarget = {
  ref?: Ref<HTMLElement>;
  inert?: boolean;
  "data-closing"?: boolean;
  "aria-hidden"?: boolean;
};
type MotionMode = "expand" | "menu" | "fade" | "panel" | "none";

function frames(element: HTMLElement, mode: MotionMode): Keyframe[] {
  if (mode === "expand") {
    const common = { overflow: "clip", minHeight: "0px" };
    return [
      { ...common, height: "0px", opacity: 0, paddingBlock: "0px", marginBlock: "0px" },
      { ...common, height: element.offsetHeight + "px", opacity: 1 },
    ];
  }
  if (mode === "fade") return [{ opacity: 0 }, { opacity: 1 }];
  // Individual translate leaves the layout's centering transform intact.
  return [
    { translate: mode === "panel" ? "0 16px" : "0 -5px", opacity: 0 },
    { translate: "0 0", opacity: 1 },
  ];
}

export function Presence({
  show,
  mode = "menu",
  children,
  onExit,
}: {
  show: boolean;
  mode?: MotionMode;
  children: ReactElement<MotionTarget> | false | null | undefined;
  onExit?: () => void;
}) {
  const [present, setPresent] = useState(show);
  const last = useRef<ReactElement<MotionTarget> | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const animation = useRef<Animation | null>(null);
  const complete = useRef(onExit);
  const child = show ? children : present && last.current;
  const ref = child ? child.props.ref : undefined;
  const attach = useCallback(
    (node: HTMLElement | null) => {
      target.current = node;
      if (typeof ref === "function") return ref(node);
      if (ref) ref.current = node;
    },
    [ref],
  );

  useLayoutEffect(() => {
    complete.current = onExit;
    if (show) last.current = children || null;
    else if (!present) last.current = null;
  });

  useLayoutEffect(() => {
    return () => {
      animation.current?.cancel();
      animation.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const element = target.current;
    if (!element && !show && !last.current) return;
    if (show) setPresent(true);
    function finish() {
      if (!show) {
        setPresent(false);
        complete.current?.();
      }
    }

    const running = animation.current;
    if (!element?.animate || document.hidden || mode === "none" || reducedMotion()) {
      running?.cancel();
      animation.current = null;
      finish();
      return;
    }
    const cancelTiles = element.id === "menu" ? cascade(element, !show) : undefined;
    const styles = getComputedStyle(element);
    const token = mode === "panel" ? "--co-panel" : mode === "fade" ? "--co-micro" : "--co-expand";
    const duration = durationMs(styles.getPropertyValue(token));
    // Interrupt a quick reversal exactly where it is, including unfinished expansions.
    const play =
      running?.playState === "running" && (running.effect as KeyframeEffect).target === element
        ? running
        : element.animate(frames(element, mode), {
            duration,
            easing: styles.getPropertyValue("--co-ease").trim() || "ease-out",
            direction: show ? "normal" : "reverse",
          });
    if (running === play) play.reverse();
    else running?.cancel();
    animation.current = play;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => {
      if (document.hidden || media.matches) play.finish();
    };
    const cleanup = () => {
      document.removeEventListener("visibilitychange", stop);
      media.removeEventListener("change", stop);
      cancelTiles?.();
      play.onfinish = null;
    };
    play.onfinish = () => {
      cleanup();
      animation.current = null;
      finish();
    };
    document.addEventListener("visibilitychange", stop);
    media.addEventListener("change", stop);
    return cleanup;
  }, [show, mode]);

  if (!child) return null;
  return cloneElement(child, {
    ref: attach,
    ...(!show && { inert: true, "data-closing": true, "aria-hidden": true }),
  });
}

let changing: { transition: ViewTransition; clear: () => void } | undefined;
let finishFallback: (() => void) | undefined;

// Restrict the old and new frames to the changing panel. Navigation, the keyboard
// target and the rest of the shell stay live during the crossfade.
export function transitionContent(
  change: () => void,
  target: HTMLElement | null = document.getElementById("office"),
) {
  finishFallback?.();
  changing?.transition.skipTransition();
  changing?.clear();
  if (!target || document.hidden || reducedMotion()) {
    change();
    return;
  }
  const screen = target.tagName === "MAIN";
  if (!document.startViewTransition) {
    if (!screen || !target.animate) return change();
    const stop = cascade(target, true);
    const end = () => {
      clearTimeout(timer);
      stop();
      finishFallback = undefined;
      change();
    };
    const timer = setTimeout(end, 120);
    finishFallback = end;
    return;
  }
  const root = document.documentElement;
  root.classList.add("co-transition");
  let release: (() => void) | undefined;
  if (screen) release = captureExit(target);
  else target.classList.add("co-transition-target");
  const resetTiles = () => {
    release?.();
    release = undefined;
  };
  const clear = () => {
    resetTiles();
    root.classList.remove("co-transition");
    target.classList.remove("co-transition-target");
    changing = undefined;
  };
  const next = document.startViewTransition(() => {
    resetTiles();
    change();
  });
  changing = { transition: next, clear };
  const clean = () => {
    if (changing?.transition === next) clear();
  };
  void next.ready.catch(() => {});
  void next.finished.then(clean, clean);
}
