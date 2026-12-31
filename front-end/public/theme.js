/* eslint-env browser */
// A blocking, same-origin script for the first paint, before Expo loads its CSS and
// bundle. The offline document uses the same theme without loading any session code.
(() => {
  const html = document.documentElement;
  const paper = {
    iris: ["#f4f1fa", "#1b182b"],
    caju: ["#fff3e8", "#271b1b"],
    mar: ["#eef5fc", "#111f31"],
  };
  let palette = "iris";
  let mode;
  html.dataset.pattern = "corujas";
  try {
    const choice = localStorage.getItem("cori-palette");
    if (choice === "mar" || choice === "caju") palette = choice;
    mode = localStorage.getItem("cori-theme");
    html.dataset.pattern = localStorage.getItem("cori-pattern") || "corujas";
  } catch {
    // Storage may be disabled. Keep the system mode and the default palette.
  }
  const dark =
    mode === "dark" ||
    (mode !== "light" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  const color = paper[palette][dark ? 1 : 0];
  html.dataset.theme = dark ? "dark" : "light";
  html.dataset.palette = palette;
  if (window.navigator.standalone) html.dataset.iosStandalone = "true";
  html.style.setProperty("--initial-paper", color);
  document.querySelector('meta[name="theme-color"]').setAttribute("content", color);
})();
