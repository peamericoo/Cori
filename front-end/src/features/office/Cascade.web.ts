import { useLayoutEffect, useRef } from "react";
import { authStore } from "../auth/store/authStore";
import { durationMs, reducedMotion } from "./MotionTiming.web";
import "./arrival.css";

// Animate meaningful units. Never split text, the days in a calendar, or a
// control from its label. Persistent chrome is outside these scrolling panes.
const groups = [
  // The patient landscape is positioned relative to the full scene. Moving
  // its header would change the containing block and crop the image.
  ".co-entry > .co-hello",
  ".co-entry > label:not([hidden])",
  ".co-entry-links > *",
  ".co-login-actions",
  ".co-alternatives",
  ".da-choice h1",
  ".da-choice button",
  ".co-vista:not(.pt-heading) > :not(.co-greece)",
  ".pt-heading > h1",
  ".pt-heading > .pt-zone",
  ".co-home > header > div",
  ".co-metrics > *",
  ".co-care > *",
  ".cal-nav",
  ".cal-switch",
  ".co-week",
  ".cal-jump",
  ".co-month",
  ".cal-year",
  ".co-actions",
  ".co-event",
  ".co-empty",
  ".co-next",
  ".co-settings > *",
  ".co-config > .co-sheet",
  ".pd-search",
  ".pd-tools",
  ".pd-card",
  ".pd-empty",
  ".fin-book",
  ".fin-tools",
  ".fin-entry",
  ".crdesk > :not(.crdesk-top)",
  ".co-legacy > div",
  ".pt-hero",
  ".pt-empty:not(.co-wait-status)",
  ".pt-month",
  ".pt-visit",
  ".pt-link",
  ".pt-filter",
  ".pt-profile",
  ".pt-item",
  ".pt-stack > :not(.co-vista, .co-fit)",
  ".pt-page > details",
  ".jr-invite",
  ".jr-body > *",
  ".jr-hint",
  ".co-answer:not([hidden]) > *",
  "#menu nav > *",
  "#menu .co-account",
].join(",");

function visibleGroups(panel: HTMLElement) {
  const clip = panel.getBoundingClientRect();
  const top = Math.max(0, clip.top);
  const bottom = Math.min(innerHeight, clip.bottom);
  const units: { node: HTMLElement; rect: DOMRect }[] = [];
  for (const node of Array.from(panel.querySelectorAll<HTMLElement>(groups))) {
    if (units.at(-1)?.node.contains(node) || node.closest("[data-presence]:not(#menu)")) continue;
    const rect = node.getBoundingClientRect();
    if (
      rect.width &&
      rect.height &&
      rect.bottom > top &&
      rect.top < bottom &&
      rect.right > 0 &&
      rect.left < innerWidth
    )
      units.push({ node, rect });
  }
  return units.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
}

// A single clock per surface. Shorten the tail of long lists instead of
// extending the cascade. Never scale text or translate a landscape's parent.
function enter(panel: HTMLElement, nodes: HTMLElement[]) {
  const styles = getComputedStyle(panel);
  const menu = panel.id === "menu";
  const interval = durationMs(styles.getPropertyValue("--co-stagger"));
  const duration = durationMs(styles.getPropertyValue(menu ? "--co-menu" : "--co-nav"));
  const easing = styles.getPropertyValue("--co-ease").trim() || "ease-out";
  const distance = menu ? 8 : parseFloat(styles.getPropertyValue("--co-panel-offset"));
  const effects = nodes.map((node, index) => {
    const delay = interval * Math.min(5, index + Number(menu));
    // On direct replacements a visible anchor prevents an empty first paint.
    const anchor = !menu && (index === 0 || node.matches("h1"));
    return node.animate(
      [
        { translate: "0 " + (anchor ? distance / 2 : distance) + "px", opacity: anchor ? 0.62 : 0 },
        { translate: "0 0", opacity: 1 },
      ],
      {
        id: "cori-enter",
        duration: menu ? duration - delay : duration,
        delay,
        easing,
        fill: "backwards",
      },
    );
  });
  return entranceGroup(effects);
}

// Keep only the effects this surface created. A quick dismissal freezes the
// remaining stagger, and reopening resumes the same items from the same pose.
export function entranceGroup(effects: Animation[]) {
  return {
    cancel: () => effects.forEach((effect) => effect.cancel()),
    setEntering(entering: boolean) {
      for (const effect of effects) {
        if (entering && effect.playState === "paused") effect.play();
        if (!entering && effect.playState === "running") {
          const time = effect.currentTime;
          effect.pause();
          if (time !== null) effect.currentTime = time;
        }
      }
    },
  };
}

export function cascade(panel: HTMLElement) {
  return enter(
    panel,
    visibleGroups(panel).map(({ node }) => node),
  );
}

export function useCascade(selector: string, screen: string) {
  useLayoutEffect(() => {
    const panel = document.querySelector<HTMLElement>(selector);
    if (!panel?.animate || document.hidden || reducedMotion()) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const seen = new Set<HTMLElement>();
    const cleanups: (() => void)[] = [];
    // A cold launch may commit a heading first. Keep looking only until the
    // first batch of actual controls, never reanimate on a realtime refresh.
    const observer = new MutationObserver(scan);
    function scan() {
      if (!panel) return;
      const units = visibleGroups(panel).map(({ node }) => node);
      const fresh = units.filter((node) => !seen.has(node));
      if (fresh.length) {
        cleanups.push(enter(panel, fresh).cancel);
        fresh.forEach((node) => seen.add(node));
      }
      if (units.some((node) => !node.closest(".co-vista,.co-home > header"))) observer.disconnect();
    }
    observer.observe(panel, { subtree: true, childList: true });
    scan();
    const cancel = () => {
      observer.disconnect();
      cleanups.splice(0).forEach((fn) => fn());
    };
    media.addEventListener("change", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      cancel();
      media.removeEventListener("change", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [selector, screen]);
}

// Native snapshots only for fully visible outgoing units. In particular,
// never lift a scrolled card above the app bars or snapshot the entire root.
export function captureExit(panel: HTMLElement) {
  const bounds = panel.getBoundingClientRect();
  const tiles = visibleGroups(panel)
    .filter(({ rect }) => rect.top >= bounds.top && rect.bottom <= bounds.bottom)
    .reverse();
  tiles.forEach(({ node }, i) => {
    node.style.viewTransitionName = "cori-tile-" + i;
  });
  return () => tiles.forEach(({ node }) => node.style.removeProperty("view-transition-name"));
}

// Never capture a screenshot of an authentication form. The only reusable
// layer is the public landscape. No fields, identifiers or app data leave
// their React tree, even when the next screen takes time to mount.
let endArrival: (() => void) | undefined;
export function useAccessExit() {
  useLayoutEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    endArrival?.();
    const choice = document.querySelector<HTMLElement>(".da-choice");
    const stop = choice?.animate && !reduced.matches ? cascade(choice).cancel : undefined;
    return () => {
      stop?.();
      if (
        authStore.getState().status !== "authenticated" ||
        document.hidden ||
        reduced.matches ||
        !document.body.animate
      )
        return;
      endArrival?.();
      const layer = document.createElement("div");
      layer.className = "co-arrival";
      layer.inert = true;
      layer.setAttribute("aria-hidden", "true");
      const art = document.querySelector<HTMLElement>(
        choice ? ".da-choice > .co-greece" : ".co-login .co-landscape .co-greece",
      );
      if (choice) layer.classList.add("co-choice-arrival");
      if (art) {
        const box = art.getBoundingClientRect();
        const image = art.cloneNode(true) as HTMLElement;
        const depth = image.querySelector<HTMLElement>(".co-depth");
        const source = art.querySelector(".co-depth");
        if (depth && source) {
          depth.style.transform = getComputedStyle(source).transform;
          depth.style.transition = "none";
          const originals = source.querySelectorAll("img");
          depth.querySelectorAll("img").forEach((img, i) => {
            img.style.opacity = getComputedStyle(originals[i]).opacity;
            img.style.objectPosition = getComputedStyle(originals[i]).objectPosition;
          });
        }
        Object.assign(image.style, {
          width: box.width + "px",
          height: box.height + "px",
          left: box.left + "px",
          top: box.top + "px",
        });
        layer.appendChild(image);
      }
      document.body.appendChild(layer);
      const style = getComputedStyle(layer);
      const effect = layer.animate(
        [
          { opacity: art ? 1 : 0.42, translate: "0 0" },
          { opacity: 0, translate: "0 -4%" },
        ],
        {
          id: "cori-arrival",
          duration: durationMs(style.getPropertyValue("--co-panel")),
          easing: style.getPropertyValue("--co-ease").trim() || "ease-out",
          fill: "both",
        },
      );
      const finish = () => {
        effect.onfinish = effect.oncancel = null;
        effect.cancel();
        layer.remove();
        reduced.removeEventListener("change", finish);
        document.removeEventListener("visibilitychange", finish);
        if (endArrival === finish) endArrival = undefined;
      };
      endArrival = finish;
      effect.onfinish = effect.oncancel = finish;
      reduced.addEventListener("change", finish);
      document.addEventListener("visibilitychange", finish);
    };
  }, []);
}

// Replacing a date or a filter should move only the results. Keep the active
// controls, focus and scroll position in place. The screen owns initial entry.
export function useResults(selector: string, key: string) {
  const previous = useRef(key);
  useLayoutEffect(() => {
    if (key === previous.current) return;
    previous.current = key;
    if (document.hidden || reducedMotion()) return;
    const panel = document.querySelector<HTMLElement>(selector);
    if (!panel?.animate) return;
    const nodes = visibleGroups(panel)
      .filter(({ node }) =>
        node.matches(
          ".co-week,.co-month,.cal-year,.co-event,.pt-month,.pt-visit,.co-empty,.pt-empty",
        ),
      )
      .map(({ node }) => node);
    const stop = enter(panel, nodes).cancel;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    media.addEventListener("change", stop);
    document.addEventListener("visibilitychange", stop);
    return () => {
      stop();
      media.removeEventListener("change", stop);
      document.removeEventListener("visibilitychange", stop);
    };
  }, [selector, key]);
}
