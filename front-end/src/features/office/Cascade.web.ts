import { useLayoutEffect } from "react";

// Animate meaningful units. Never split text, the days in a calendar, or a
// control from its label. Persistent chrome is outside these scrolling panes.
const groups = [
  // The patient landscape is positioned relative to the full scene. Moving
  // its header would change the containing block and crop the image.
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
    const cancel = cascade(panel);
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
