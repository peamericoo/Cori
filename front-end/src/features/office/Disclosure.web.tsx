import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { durationMs, reducedMotion } from "./MotionTiming.web";

// Modern browsers interpolate native details, including grouped disclosures.
// On older WebKit, leave the body mounted until the closing height is painted.
// A real summary retains keyboard activation, focus and find-in-page semantics.
export function Disclosure({ name, ...props }: ComponentProps<"details">) {
  const ref = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (
      !element?.animate ||
      (CSS.supports("selector(details::details-content)") &&
        CSS.supports("interpolate-size: allow-keywords"))
    )
      return;
    const summary = element.querySelector("summary");
    if (!summary) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const parent = element.parentElement;
    let animation: Animation | undefined;
    let expanded = element.open;
    // Native exclusive groups close siblings before their last frame can play.
    if (name) element.removeAttribute("name");

    function stop() {
      if (animation) animation.onfinish = null;
      animation?.cancel();
      animation = undefined;
    }
    function settle() {
      stop();
      if (element) element.open = expanded;
    }
    function set(next: boolean) {
      if (!element || !summary || !parent) return;
      if (next && name) parent.dispatchEvent(new CustomEvent("cori:disclose", { detail: element }));
      const from = element.getBoundingClientRect().height;
      stop();
      expanded = next;
      if (document.hidden || reducedMotion()) return settle();
      element.open = true;
      const style = getComputedStyle(element);
      const height = next
        ? element.getBoundingClientRect().height
        : summary.getBoundingClientRect().height +
          parseFloat(style.paddingTop) * 2 +
          parseFloat(style.borderTopWidth) +
          parseFloat(style.borderBottomWidth);
      animation = element.animate(
        [
          { height: from + "px", overflow: "clip" },
          { height: height + "px", overflow: "clip" },
        ],
        {
          id: "cori-disclosure",
          duration: durationMs(style.getPropertyValue("--co-expand")),
          easing: style.getPropertyValue("--co-ease").trim() || "ease-out",
          fill: "both",
        },
      );
      animation.onfinish = settle;
    }
    function toggle(event: MouseEvent) {
      if (event.defaultPrevented) return;
      event.preventDefault();
      set(!(animation ? expanded : element?.open));
    }
    function closeSibling(event: Event) {
      const other = (event as CustomEvent<HTMLDetailsElement>).detail;
      if (element?.open && other !== element && name === other.dataset.group) set(false);
    }
    if (name) parent?.addEventListener("cori:disclose", closeSibling);
    summary.addEventListener("click", toggle);
    media.addEventListener("change", settle);
    document.addEventListener("visibilitychange", settle);
    return () => {
      stop();
      if (name) element.setAttribute("name", name);
      parent?.removeEventListener("cori:disclose", closeSibling);
      summary.removeEventListener("click", toggle);
      media.removeEventListener("change", settle);
      document.removeEventListener("visibilitychange", settle);
    };
  }, [name]);
  return <details {...props} name={name} data-group={name} ref={ref} />;
}
