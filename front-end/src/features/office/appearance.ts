export const palettes = [
  ["mata", "Mata", "#164c45", "#efb678"],
  ["iris", "Íris", "#504282", "#cfbdf5"],
  ["caju", "Caju", "#863d2b", "#ffb389"],
] as const;
type Palette = (typeof palettes)[number][0];
type Mode = "light" | "dark" | "auto";
const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
const callbacks = new Set<() => void>();
let mode: Mode = "auto";
let palette: Palette = "mata";
let snapshot = { mode: mode as Mode, palette: palette as Palette, dark: false };
function apply() {
  const dark = mode === "auto" ? Boolean(media?.matches) : mode === "dark";
  snapshot = { mode, palette, dark };
  if (typeof document !== "undefined") {
    const html = document.documentElement;
    html.dataset.theme = dark ? "dark" : "light";
    html.dataset.palette = palette;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        "content",
        getComputedStyle(html).getPropertyValue("--paper").trim() || (dark ? "#122320" : "#faf8f3"),
      );
  }
  callbacks.forEach((cb) => cb());
}
function load() {
  try {
    const saved = localStorage.getItem("cori-theme");
    mode = saved === "dark" || saved === "light" ? saved : "auto";
    palette =
      palettes.find(([value]) => value === localStorage.getItem("cori-palette"))?.[0] ?? "mata";
  } catch {
    /* Fall back to the current tab. */
  }
  apply();
}
export const appearance = {
  read: () => snapshot,
  listen(cb: () => void) {
    callbacks.add(cb);
    return () => {
      callbacks.delete(cb);
    };
  },
  change(nextMode: Mode, nextPalette: Palette = palette) {
    mode = nextMode;
    palette = nextPalette;
    try {
      localStorage.setItem("cori-theme", mode);
      localStorage.setItem("cori-palette", palette);
    } catch {
      /* Browser storage is optional. */
    }
    apply();
  },
};
if (typeof document !== "undefined") {
  load();
  media?.addEventListener?.("change", () => {
    if (mode === "auto") apply();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === null || e.key === "cori-theme" || e.key === "cori-palette") load();
  });
}
