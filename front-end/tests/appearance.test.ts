import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { palettes } from "../src/features/office/appearance";

const script = readFileSync("public/theme.js", "utf8");
const style = readFileSync("src/features/office/surface.css", "utf8");

function colors(palette: string, dark: boolean) {
  const selector = 'html[data-palette="' + palette + '"]' + (dark ? '[data-theme="dark"]' : "");
  const block = style.match(
    new RegExp(selector.replace(/[[\]]/g, "\\$&") + "\\s*\\{([^}]+)\\}"),
  )?.[1];
  if (!block) throw new Error("Missing colors for " + selector);
  return Object.fromEntries(
    Array.from(block.matchAll(/--([a-z]+):\s*(#[\da-f]{6});/gi), ([, key, value]) => [key, value]),
  );
}
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function boot(palette: string | null, mode: string | null, systemDark = false, blocked = false) {
  const stored = new Map<string, string | null>([
    ["cori-palette", palette],
    ["cori-theme", mode],
  ]);
  const media = Object.assign(new EventTarget(), { matches: systemDark });
  const html = { dataset: {} as Record<string, string>, style: { setProperty: jest.fn() } };
  const theme = { setAttribute: jest.fn() };
  const context = {
    window: Object.assign(new EventTarget(), {
      navigator: { standalone: true },
      matchMedia: () => media,
    }),
    document: { documentElement: html, querySelector: () => theme },
    localStorage: {
      getItem(key: string) {
        if (blocked) throw new Error("Blocked");
        return stored.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        if (blocked) throw new Error("Blocked");
        stored.set(key, value);
      },
    },
    matchMedia: () => media,
    getComputedStyle: () => ({
      getPropertyValue: () => colors(html.dataset.palette, html.dataset.theme === "dark").paper,
    }),
  };
  runInNewContext(script, context);
  return { stored, media, html, theme, context };
}

it.each(palettes)("matches the first paint, theme color and text contrast for %s", (palette) => {
  for (const dark of [false, true]) {
    const mode = dark ? "dark" : "light";
    const { html, theme } = boot(palette, mode, !dark);
    const css = colors(palette, dark);
    expect(html.dataset).toMatchObject({
      theme: mode,
      palette,
      iosStandalone: "true",
      pattern: "corujas",
    });
    expect(html.style.setProperty).toHaveBeenCalledWith("--initial-paper", css.paper);
    expect(theme.setAttribute).toHaveBeenCalledWith("content", css.paper);
    expect(css.surface).not.toBe("#ffffff");
    for (const background of [css.paper, css.surface, css.mint]) {
      for (const text of [css.ink, css.muted, css.green]) {
        const a = luminance(background),
          b = luminance(text);
        expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

it("uses the default paper in the install manifest and both HTML entry points", () => {
  const paper = colors("iris", false).paper;
  expect(JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"))).toMatchObject({
    theme_color: paper,
    background_color: paper,
  });
  for (const file of ["public/index.html", "public/offline.html"]) {
    const html = readFileSync(file, "utf8");
    expect(html).toContain('name="theme-color" content="' + paper + '"');
    expect(html).toContain("viewport-fit=cover");
    expect(html).toContain('<script src="/theme.js"></script>');
  }
  expect(readFileSync("public/sw.js", "utf8")).toContain('"/theme.js"');
});

it.each([false, true])(
  "uses Íris for retired preferences, even with storage blocked (%s)",
  (blocked) => {
    const { context, html, stored, media, theme } = boot("mata", "dark", true, blocked);
    expect(html.dataset).toMatchObject({ palette: "iris", theme: "dark" });
    Object.assign(globalThis, context);
    try {
      jest.isolateModules(() => {
        const { appearance } = jest.requireActual<
          typeof import("../src/features/office/appearance")
        >("../src/features/office/appearance");
        expect(appearance.read()).toEqual({
          mode: blocked ? "auto" : "dark",
          palette: "iris",
          dark: true,
        });
        if (!blocked) expect(stored.get("cori-palette")).toBe("iris");
        appearance.change("auto", "mar");
        media.matches = false;
        media.dispatchEvent(new Event("change"));
        expect(html.dataset).toMatchObject({ palette: "mar", theme: "light" });
        expect(theme.setAttribute).toHaveBeenLastCalledWith("content", colors("mar", false).paper);
        if (!blocked) {
          stored.set("cori-palette", "caju");
          context.window.dispatchEvent(
            Object.assign(new Event("storage"), { key: "cori-palette" }),
          );
          expect(appearance.read().palette).toBe("caju");
        }
      });
    } finally {
      for (const key of Object.keys(context)) Reflect.deleteProperty(globalThis, key);
    }
  },
);

it.each(["web", "android", "ios"])("supplies usable navigation colors for %s", (platform) => {
  jest.isolateModules(() => {
    jest.doMock("react-native", () => ({
      Platform: { OS: platform },
      StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1 },
    }));
    const { appColors, navigationTheme, createBottomTabBarStyle } = jest.requireActual<
      typeof import("../src/shared/ui/navigationTheme")
    >("../src/shared/ui/navigationTheme");
    if (platform === "web") {
      expect(navigationTheme.sceneContainer.backgroundColor).toBe("var(--paper)");
      expect(navigationTheme.header.backgroundColor).toBe("var(--surface)");
      expect(createBottomTabBarStyle(34).backgroundColor).toBe("var(--surface)");
      expect(appColors.primary).toBe("var(--green)");
    } else {
      for (const value of Object.values(appColors)) expect(value).toMatch(/^#[0-9A-F]{6}$/i);
    }
    jest.dontMock("react-native");
  });
});
