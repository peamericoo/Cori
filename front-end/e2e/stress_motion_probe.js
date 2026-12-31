/* eslint-env browser */
// Runs only in the synthetic browser after login. Save numeric samples, never text.
(() => {
  const one = (selector, parent = document) => parent.querySelector(selector);
  const all = (selector, parent = document) => [...parent.querySelectorAll(selector)];
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const now = () => Math.round(performance.now() * 10) / 10;
  const round = (x) => Math.round(x * 100) / 100;
  const modal = "dialog[open]";
  const sessions = ".co-event";
  const tabs = ".co-tabs";
  const menu = '[aria-label="Menu"]';
  const selectors = {
    consult: sessions,
    dismiss: 'dialog[open] [aria-label="Fechar"]',
    tools: menu,
    home: tabs + " > :first-child",
    next: tabs + " > :nth-child(2)",
    patients: tabs + " > :nth-child(3)",
    account: tabs + " > :nth-child(5)",
    calendar: '[aria-label="Calendário de consultas"]',
    contact: ".pd-contact",
    actions: ".pd-toggle",
    history: ".vs-history button",
    cancel: "dialog .vs-actions button.danger",
  };

  function find(key) {
    if (key === "reply" || key === "back") {
      const label = key === "reply" ? "Recusar horário" : "Voltar";
      return all("button").find(
        (e) =>
          e.textContent.trim() === label &&
          !e.closest("[hidden],[inert]") &&
          !!e.closest(".pt-check") === (key === "back"),
      );
    }
    return one(selectors[key]);
  }

  function visible(e) {
    return e?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  }
  // A decorative grid may intentionally bleed beyond a summary's padding.
  // Flag actual text rectangles separately from a scrollWidth discrepancy.
  function textOverflow(el) {
    const box = el.getBoundingClientRect();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = new Range();
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent?.trim()) continue;
      range.selectNodeContents(walker.currentNode);
      for (const r of range.getClientRects()) {
        if (r.width && (r.left < box.left - 2 || r.right > box.right + 2)) return true;
      }
    }
    return false;
  }

  function inspect() {
    const surfaces = all("dialog[open], #menu.is-open, .pt-check");
    const owner = surfaces[0] || document;
    const current = all(tabs + ' > [aria-current="page"]');
    const main = one("main");
    const controls = all("a, button, summary, textarea", owner).filter(
      (e) => !e.closest("[inert], [hidden]") && !e.disabled && e.clientWidth > 1,
    );
    const transparentHits = controls.filter((e) => {
      if (visible(e)) return false;
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    });
    const checkOverflow = all("h1, h2, strong, button, p, summary", owner).filter(
      (e) => visible(e) && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2,
    );
    const nav = all(tabs + " > :is(a,button)").filter(visible);
    const intersects = nav.some((item, i) => {
      if (!i) return false;
      const a = item.getBoundingClientRect(),
        b = nav[i - 1].getBoundingClientRect();
      return a.left < b.right - 1 && a.top < b.bottom;
    });
    return {
      tab: current.length === 1 ? nav.indexOf(current[0]) + 1 : -1,
      dialogs: all(modal).length,
      closing: all("[data-closing=true]").length,
      focus: document.activeElement === one(sessions) || document.activeElement === find("reply"),
      menu: !!one("#menu.is-open"),
      panel: !!one(".pt-check"),
      mainInert: !!main?.inert,
      mainVisible: !!visible(main),
      scroll: main?.scrollTop,
      leftover: all('[style*="view-transition-name"], html.co-transition, .co-arrival').length,
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      overflowCandidates: checkOverflow.length,
      textOverflow: checkOverflow.filter(textOverflow).length,
      expanded: !!one(".pt-calendar[open], .pd-card[data-open=true]"),
      overlap: intersects || surfaces.length > 1,
      invisibleTargets: transparentHits.length,
      loading: all(".co-greece img").filter((e) => !e.complete && visible(e)).length,
      stretched: all(".co-greece img").filter((e) => {
        const r = e.getBoundingClientRect();
        if (!visible(e) || !e.naturalHeight || !r.height) return false;
        return (
          getComputedStyle(e).objectFit === "fill" &&
          Math.abs(1 - e.naturalWidth / e.naturalHeight / (r.width / r.height)) > 0.02
        );
      }).length,
    };
  }

  // Geometry inspection is intentionally absent from the performance runs.
  // Preserve actual event times. A slow renderer may exceed the target spacing.
  const names = new WeakMap();
  let id = 0;
  function identify(node) {
    if (!names.has(node)) names.set(node, ++id);
    return names.get(node);
  }
  const fontEvents = [];
  for (const kind of ["loading", "loadingdone", "loadingerror"]) {
    document.fonts.addEventListener(kind, () => fontEvents.push([now(), kind]));
  }

  function sample(index) {
    const d = one(modal) || one("#menu.is-open") || one(".pt-check");
    const n = one(tabs);
    const m = one("main");
    const el = d || one(".pd-card") || one(".pt-calendar");
    const r = el?.getBoundingClientRect(),
      bar = n?.getBoundingClientRect();
    const h = d && one("h1, header, nav > :first-child", d);
    const contents = d && one("nav > :last-child, .vs-actions, .pt-message", d);
    const collisions = new WeakMap();
    let duplicate = 0;
    for (const animation of document.getAnimations()) {
      const effect = animation.effect,
        target = effect?.target;
      if (!target || effect.pseudoElement || animation.playState !== "running") continue;
      const keys = Object.keys(effect.getKeyframes()[0] || {});
      const seen = collisions.get(target) || new Set();
      for (const property of keys) {
        if (!["opacity", "transform", "translate", "height", "scale"].includes(property)) continue;
        if (seen.has(property)) duplicate++;
        seen.add(property);
      }
      collisions.set(target, seen);
    }
    const cold = all(".co-greece img").some((e) => !e.complete && visible(e));
    const style = el && getComputedStyle(el);
    return [
      now(),
      index,
      d ? identify(d) : null,
      d?.dataset.closing === "true",
      el ? round(+style.opacity) : null,
      r ? round(r.y) : null,
      r ? round(r.height) : null,
      d?.matches(modal) ? round(+getComputedStyle(d, "::backdrop").opacity) : null,
      h ? round(+getComputedStyle(h).opacity) : null,
      bar ? round(bar.top) : null,
      !!visible(m),
      duplicate,
      cold,
      contents ? round(+getComputedStyle(contents).opacity) : null,
      r ? round(r.x) : null,
      r ? round(r.width) : null,
      h ? round(h.getBoundingClientRect().height) : null,
    ];
  }
  async function exercise({ actions, spacing, settle = 500 }) {
    const samples = [],
      events = [],
      missing = [];
    const before = inspect();
    let running = true;
    const startFont = fontEvents.length;
    function tick() {
      if (running) {
        samples.push(sample(events.length));
        requestAnimationFrame(tick);
      }
    }
    tick();
    for (let i = 0; i < actions.length; i++) {
      const key = actions[i];
      if (i) await pause(Math.max(0, events[i - 1][1] + spacing - now()));
      const el = find(key);
      const blocked = !!(el?.disabled || el?.closest("[inert],[hidden]"));
      const underDialog = !!one(modal) && !el?.closest(modal);
      events.push([key, now(), blocked, underDialog]);
      if (!el || blocked) {
        missing.push(key);
        continue;
      }
      if (key === "consult" || key === "reply") el.focus({ preventScroll: true });
      el.click();
    }
    await pause(settle);
    const firstCheck = inspect();
    running = false;
    let late = false;
    if (firstCheck.leftover || firstCheck.closing || firstCheck.invisibleTargets) {
      // Preserve the 500ms snapshot, distinguishing a slow handoff from a stuck one.
      late = true;
      await pause(650);
    }
    return {
      before,
      firstCheck,
      after: late ? inspect() : firstCheck,
      samples,
      events,
      missing,
      spacing,
      fontEvents: fontEvents.slice(startFont),
    };
  }
  window.stress = { inspect, exercise, find };
})();
