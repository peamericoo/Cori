export const palettes = [
  ["iris", "Íris", "#554485", "#cfbdf5"],
  ["caju", "Caju", "#8a3826", "#ffb389"],
  ["mar", "Mar", "#155690", "#9bd2ff"],
] as const;
type Palette = (typeof palettes)[number][0];
type Mode = "light" | "dark" | "auto";
type Appearance = { mode: Mode; palette: Palette; dark: boolean };

const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
const callbacks = new Set<() => void>();
const defaultPalette = palettes[0][0];
let snapshot: Appearance = { mode: "auto", palette: defaultPalette, dark: !!media?.matches };

function apply(mode: Mode, palette: Palette) {
  const dark = mode === "auto" ? !!media?.matches : mode === "dark";
  snapshot = { mode, palette, dark };
  if (typeof document !== "undefined") {
    const html = document.documentElement;
    html.dataset.theme = dark ? "dark" : "light";
    html.dataset.palette = palette;
    // Read the resolved palette after the data attributes change, including in standalone mode.
    const paper = getComputedStyle(html).getPropertyValue("--paper").trim();
    if (paper) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", paper);
  }
  callbacks.forEach((cb) => cb());
}

function load() {
  let mode: Mode = "auto";
  let palette: Palette = defaultPalette;
  try {
    const saved = localStorage.getItem("cori-theme");
    if (saved === "dark" || saved === "light") mode = saved;
    const stored = localStorage.getItem("cori-palette");
    palette = palettes.find(([value]) => value === stored)?.[0] ?? defaultPalette;
    // Migrate retired and invalid choices without resetting an explicit light/dark preference.
    if (stored !== null && stored !== palette) localStorage.setItem("cori-palette", palette);
  } catch {
    // In private browsing the defaults or a successfully read preference still apply.
  }
  apply(mode, palette);
}

export const appearance = {
  read: () => snapshot,
  listen(cb: () => void) {
    callbacks.add(cb);
    return () => callbacks.delete(cb);
  },
  change(nextMode: Mode, nextPalette: Palette = snapshot.palette) {
    try {
      localStorage.setItem("cori-theme", nextMode);
      localStorage.setItem("cori-palette", nextPalette);
    } catch {
      // The choice is also usable without browser storage.
    }
    apply(nextMode, nextPalette);
  },
};

if (typeof document !== "undefined") {
  load();
  media?.addEventListener?.("change", () => {
    if (snapshot.mode === "auto") apply("auto", snapshot.palette);
  });
  window.addEventListener("storage", (event) => {
    if (event.key === null || event.key === "cori-theme" || event.key === "cori-palette") load();
  });
}
