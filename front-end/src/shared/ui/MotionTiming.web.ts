// Expo may minify "245ms" to ".245s" in a production stylesheet.
export function durationMs(value: string) {
  const text = value.trim();
  const duration = parseFloat(text);
  return Number.isFinite(duration) ? duration * (text.endsWith("ms") ? 1 : 1000) : 200;
}

export function reducedMotion() {
  return typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;
}
