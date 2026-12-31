import { useLayoutEffect } from "react";
import { authStore } from "../auth/store/authStore";
import "./arrival.css";

// Animate meaningful units. Never split text, the days in a calendar, or a
// control from its label. Persistent chrome is outside these scrolling panes.
const groups = [
  // The patient landscape is positioned relative to the full scene. Moving
  // its header would change the containing block and crop the image.
  ".da-choice h1",
  ".da-choice button",
  ".co-vista:not(.pt-heading)",
  ".pt-heading > h1",
  ".pt-heading > .pt-zone",
  ".co-home > header",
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
  ".pt-empty",
  ".pt-visit",
  ".pt-link",
  ".pt-filter",
  ".pt-profile",
  ".pt-item",
  ".pt-stack > *",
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
  const result: HTMLElement[] = [];
  for (const node of Array.from(panel.querySelectorAll<HTMLElement>(groups))) {
    const previous = result[result.length - 1];
    if (previous?.contains(node)) continue;
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height || box.bottom < clip.top || box.top > clip.bottom) continue;
    result.push(node);
    if (result.length === 14) break;
  }
  return result;
}

export function cascade(panel: HTMLElement, leaving = false) {
  const nodes = visibleGroups(panel);
  if (leaving) nodes.reverse();
  const effects = nodes.map((node, index) => {
    // Individual scale and translate preserve any existing transform on the card.
    const pose = { translate: "0 0", scale: "1", opacity: 1 };
    return node.animate(
      leaving
        ? [pose, { translate: "0 -10px", scale: ".98", opacity: 0 }]
        : [
            { translate: "0 18px", scale: ".975", opacity: 0 },
            { translate: "0 -1px", scale: "1", opacity: 1, offset: 0.78 },
            pose,
          ],
      {
        id: leaving ? "cori-leave" : "cori-enter",
        duration: leaving ? 84 : 225,
        delay: Math.min(index * (leaving ? 8 : 21), leaving ? 36 : 126),
        easing: leaving ? "ease-in" : "cubic-bezier(.22,.72,.28,1)",
        fill: leaving ? "forwards" : "backwards",
      },
    );
  });
  return () => effects.forEach((effect) => effect.cancel());
}

export function useCascade(selector: string, screen: string) {
  useLayoutEffect(() => {
    const panel = document.querySelector<HTMLElement>(selector);
    if (!panel?.animate || document.hidden) return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) return;
    // A cold launch can mount the workspace before the office policy arrives.
    // Animate the first actual content, once, rather than an empty loading pane.
    let stop: (() => void) | undefined;
    const observe = new MutationObserver(enter);
    function enter() {
      if (!panel?.querySelector(groups)) return;
      observe.disconnect();
      stop = cascade(panel);
    }
    observe.observe(panel, { subtree: true, childList: true });
    enter();
    const cancel = () => {
      observe.disconnect();
      stop?.();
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

// The browser retains just the departing tiles. No cloned patient DOM, no
// timeout before routing, and the bottom navigation stays interactive.
export function captureExit(panel: HTMLElement) {
  const tiles = visibleGroups(panel).reverse();
  tiles.forEach((tile, i) => {
    tile.style.viewTransitionName = "cori-tile-" + i;
  });
  return () => tiles.forEach((tile) => tile.style.removeProperty("view-transition-name"));
}

// Never capture a screenshot of an authentication form. The only reusable
// layer is the public landscape. No fields, identifiers or app data leave
// their React tree, even when the next screen takes time to mount.
let endArrival: (() => void) | undefined;
export function useAccessExit() {
  useLayoutEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const choice = document.querySelector<HTMLElement>(".da-choice");
    const stop = choice?.animate && !reduced.matches ? cascade(choice) : undefined;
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
      const art = document.querySelector<HTMLElement>(".co-login .co-landscape .co-greece");
      if (art) {
        const box = art.getBoundingClientRect();
        const image = art.cloneNode(true) as HTMLElement;
        Object.assign(image.style, {
          width: box.width + "px",
          height: box.height + "px",
          left: box.left + "px",
          top: box.top + "px",
        });
        layer.appendChild(image);
      }
      document.body.appendChild(layer);
      const effect = layer.animate(
        [
          { opacity: 1, translate: "0 0", scale: "1" },
          { opacity: 0.74, translate: "0 -2%", scale: "1.015", offset: 0.32 },
          { opacity: 0, translate: "0 -9%", scale: "1.045" },
        ],
        { id: "cori-arrival", duration: 300, easing: "cubic-bezier(.25,.65,.32,1)", fill: "both" },
      );
      const finish = () => {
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
