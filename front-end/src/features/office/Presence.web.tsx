import {
  cloneElement,
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { cascade, entranceGroup } from "./Cascade.web";
import { durationMs, reducedMotion } from "./MotionTiming.web";
import "./presence.css";

type MotionTarget = {
  ref?: Ref<HTMLElement>;
  inert?: boolean;
  "data-closing"?: boolean;
  "data-presence"?: MotionMode;
};
type MotionMode = "expand" | "swap" | "menu" | "fade" | "panel" | "none";
type Run = {
  element: HTMLElement;
  animation: Animation;
  from: number;
  to: number;
  dispose: () => void;
};

const Exiting = createContext(false);

// A response arriving during dismissal must not replace the visible content.
// Keep updating the source, so a reversal shows the latest result.
export function usePresented<T>(value: T) {
  const leaving = useContext(Exiting);
  const last = useRef(value);
  useLayoutEffect(() => {
    if (!leaving) last.current = value;
  });
  return leaving ? last.current : value;
}

function frame(mode: MotionMode, progress: number, offset: number): Keyframe {
  if (mode === "expand") return { gridTemplateRows: progress + "fr", opacity: progress };
  if (mode === "fade" || mode === "swap") return { opacity: progress };
  // Individual translate preserves centering transforms without scaling text.
  return { translate: "0 " + offset * (1 - progress) + "px", opacity: progress };
}

function reveal(element: HTMLElement, styles: CSSStyleDeclaration, duration: number) {
  if (element.id === "menu") return cascade(element);
  const units = element.querySelectorAll<HTMLElement>(":scope > header, :scope > .co-fit");
  const stagger = durationMs(styles.getPropertyValue("--co-stagger"));
  const effects = Array.from(units, (unit, i) => {
    const delay = (i + 1) * stagger;
    return unit.animate([{ opacity: 0 }, { opacity: 1 }], {
      id: "cori-panel-content",
      duration: Math.max(0, duration - delay),
      delay,
      easing: styles.getPropertyValue("--co-ease").trim() || "ease-out",
      fill: "backwards",
    });
  });
  return entranceGroup(effects);
}

function animateBackdrop(
  element: HTMLElement,
  from: number,
  to: number,
  timing: KeyframeAnimationOptions,
) {
  if (typeof KeyframeEffect !== "undefined" && "pseudoElement" in KeyframeEffect.prototype) {
    try {
      return element.animate([{ opacity: from }, { opacity: to }], {
        ...timing,
        id: "cori-scrim",
        pseudoElement: "::backdrop",
      });
    } catch {
      // Some engines expose pseudoElement but reject top-layer pseudo-elements.
    }
  }
  element.setAttribute("data-native-scrim", "");
}

function watchMotion(stop: () => void) {
  const media = matchMedia("(prefers-reduced-motion: reduce)");
  const settle = () => {
    if (document.hidden || media.matches) stop();
  };
  document.addEventListener("visibilitychange", settle);
  media.addEventListener("change", settle);
  return () => {
    document.removeEventListener("visibilitychange", settle);
    media.removeEventListener("change", settle);
  };
}

export function Presence({
  show,
  mode = "menu",
  children,
  initial = true,
  onExit,
}: {
  show: boolean;
  mode?: MotionMode;
  children: ReactElement<MotionTarget> | false | null | undefined;
  initial?: boolean;
  onExit?: () => void;
}) {
  const parentExiting = useContext(Exiting);
  const [present, setPresent] = useState(show);
  const first = useRef(true);
  const last = useRef<ReactElement<MotionTarget> | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const run = useRef<Run | null>(null);
  const content = useRef<ReturnType<typeof reveal> | undefined>(undefined);
  const complete = useRef(onExit);
  const child = show ? children : present && last.current;
  const ref = child && mode !== "expand" ? child.props.ref : undefined;
  const attach = useCallback(
    (node: HTMLElement | null) => {
      target.current = node;
      if (typeof ref === "function") return ref(node);
      if (ref) ref.current = node;
    },
    [ref],
  );

  // Retain the last committed subtree even if an owning form clears its selection.
  useLayoutEffect(() => {
    complete.current = onExit;
    if (show) last.current = children || null;
    else if (!present) last.current = null;
  });

  const clear = useCallback(() => {
    run.current?.dispose();
    run.current = null;
    content.current?.cancel();
    content.current = undefined;
  }, []);
  useLayoutEffect(() => clear, [clear]);

  const mounted = Boolean(child);
  useLayoutEffect(() => {
    const element = target.current;
    const skip = first.current && !initial;
    first.current = false;
    if (!mounted) return clear();
    if (show) setPresent(true);
    const exit = () => {
      setPresent(false);
      complete.current?.();
    };

    if (skip || !element?.animate || document.hidden || mode === "none" || reducedMotion()) {
      clear();
      if (!show) exit();
      return;
    }

    // A reversal starts exactly at the eased position already being painted, even
    // before the first frame. Never reverse() a pending animation at currentTime=0.
    const previous = run.current;
    const to = show ? 1 : 0;
    let from = 1 - to;
    if (previous?.element === element) {
      const progress = previous.animation.effect?.getComputedTiming().progress ?? 0;
      from = previous.from + (previous.to - previous.from) * progress;
      previous.dispose();
    } else if (previous) clear();

    const styles = getComputedStyle(element);
    const token = {
      panel: show ? (element.id === "menu" ? "--co-menu" : "--co-panel") : "--co-panel-exit",
      swap: show ? "--co-micro" : "--co-press",
      fade: "--co-micro",
      expand: "--co-expand",
      menu: "--co-expand",
    }[mode];
    const duration = durationMs(styles.getPropertyValue(token)) * Math.abs(to - from);
    // Keep a full-screen form's app bar fixed over the persistent app bar.
    const offset = element.classList.contains("co-journey")
      ? 0
      : mode === "menu"
        ? -5
        : parseFloat(styles.getPropertyValue("--co-panel-offset")) || 0;
    const timing: KeyframeAnimationOptions = {
      duration,
      // A short handoff keeps old and new labels from printing over one another.
      delay:
        mode === "swap" && show && from === 0
          ? durationMs(styles.getPropertyValue("--co-press"))
          : 0,
      easing: styles.getPropertyValue("--co-ease").trim() || "ease-out",
      fill: "both",
    };
    const animation = element.animate([frame(mode, from, offset), frame(mode, to, offset)], {
      ...timing,
      id: "cori-" + mode,
    });
    if (mode === "expand") element.setAttribute("data-moving", "");
    const dialog = mode === "panel" && element.tagName === "DIALOG";
    const scrim = dialog ? animateBackdrop(element, from, to, timing) : undefined;
    if (show && mode === "panel") {
      content.current ??= reveal(element, styles, duration);
      if (dialog && !element.matches(":focus-within")) {
        element.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
      }
    }

    content.current?.setEntering(show);

    const stop = watchMotion(() => {
      content.current?.cancel();
      content.current = undefined;
      scrim?.finish();
      animation.finish();
      // Hidden documents may not dispatch an animation event until resumed.
      finish();
    });
    const dispose = () => {
      stop();
      animation.onfinish = animation.oncancel = null;
      element.removeAttribute("data-moving");
      animation.cancel();
      scrim?.cancel();
    };
    run.current = { element, animation, from, to, dispose };
    animation.onfinish = animation.oncancel = finish;
    function finish() {
      if (run.current?.animation !== animation || !animation.onfinish) return;
      stop();
      animation.onfinish = animation.oncancel = null;
      if (show) {
        dispose();
        run.current = null;
      } else {
        // Keep BOTH the container and its scrim at zero until React has actually
        // removed the node. onfinish precedes React's next commit.
        exit();
      }
    }
  }, [clear, initial, mode, mounted, show]);

  if (!child) return null;
  const state = { "data-presence": mode, ...(!show && { inert: true, "data-closing": true }) };
  return (
    <Exiting.Provider value={parentExiting || !show}>
      {mode === "expand" ? (
        <div {...state} ref={attach}>
          <div>{child}</div>
        </div>
      ) : (
        cloneElement(child, { ...state, ref: attach })
      )}
    </Exiting.Provider>
  );
}

// Observe natural content, never the animated viewport. This keeps async data,
// validation and a mid-animation change of panel on one interruptible height.
export function MotionLayout({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = frame.current;
    const inner = box?.firstElementChild;
    if (!box?.animate || !inner || typeof ResizeObserver === "undefined") return;
    let play: Animation | undefined;
    let previous: DOMRectReadOnly | undefined;
    function reset() {
      if (play) play.onfinish = null;
      play?.cancel();
      play = undefined;
    }
    const watch = new ResizeObserver(([entry]) => {
      const old = previous;
      previous = entry.contentRect;
      if (!old || previous.width !== old.width || document.hidden || reducedMotion()) {
        reset();
        return;
      }
      if (box.closest("[data-closing]")) return;
      // Grid disclosures already interpolate layout, including this box.
      if (inner.querySelector('[data-presence="expand"][data-moving]')) {
        reset();
        return;
      }
      const from = play ? box.getBoundingClientRect().height : old.height;
      reset();
      if (Math.abs(from - previous.height) < 1) return;
      const style = getComputedStyle(box);
      play = box.animate(
        [
          { height: from + "px", overflow: "clip" },
          { height: previous.height + "px", overflow: "clip" },
        ],
        {
          id: "cori-height",
          duration: durationMs(style.getPropertyValue("--co-expand")),
          easing: style.getPropertyValue("--co-ease").trim() || "ease-out",
          fill: "backwards",
        },
      );
      play.onfinish = reset;
    });
    watch.observe(inner);
    const stop = watchMotion(reset);
    return () => {
      watch.disconnect();
      stop();
      reset();
    };
  }, []);
  return (
    <div className="co-fit" ref={frame}>
      <div>{children}</div>
    </div>
  );
}
