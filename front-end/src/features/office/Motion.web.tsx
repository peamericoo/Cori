import { captureExit } from "./Cascade.web";
import { reducedMotion } from "./MotionTiming.web";

export { durationMs, reducedMotion } from "./MotionTiming.web";
export { Presence, usePresented, MotionLayout } from "./Presence.web";

// skipTransition() cancels the visual part only. Its update callback may still
// be waiting for the old frame. Only the latest intent owns that callback.
let interrupt: ((commit: boolean) => void) | undefined;
export function cancelNavigation() {
  interrupt?.(false);
}

export function transitionContent(
  change: () => void,
  target: HTMLElement | null = document.getElementById("office"),
) {
  const interrupted = !!interrupt;
  cancelNavigation();
  if (
    interrupted ||
    !target?.isConnected ||
    document.hidden ||
    reducedMotion() ||
    !document.startViewTransition ||
    document.querySelector("#menu.is-open,dialog[open]")
  ) {
    change();
    return;
  }
  const root = document.documentElement;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const release = captureExit(target);
  let applied = false;
  let transition: ViewTransition | undefined;
  function update() {
    if (interrupt !== stop || applied) return;
    applied = true;
    release();
    if (target?.isConnected) change();
  }
  function finish() {
    if (interrupt !== stop) return;
    interrupt = undefined;
    release();
    root.classList.remove("co-transition");
    motion.removeEventListener("change", settle);
    document.removeEventListener("visibilitychange", settle);
    window.removeEventListener("popstate", cancelNavigation);
    window.removeEventListener("pagehide", cancelNavigation);
  }
  function stop(commit: boolean) {
    if (commit) update();
    finish();
    transition?.skipTransition();
  }
  function settle() {
    if (motion.matches || document.hidden) stop(true);
  }
  interrupt = stop;
  root.classList.add("co-transition");
  motion.addEventListener("change", settle);
  document.addEventListener("visibilitychange", settle);
  window.addEventListener("popstate", cancelNavigation);
  window.addEventListener("pagehide", cancelNavigation);
  try {
    transition = document.startViewTransition(update);
    void transition.ready.catch(() => {});
    void transition.finished.then(finish, finish);
  } catch {
    stop(true);
  }
}
