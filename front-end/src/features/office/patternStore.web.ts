import { decodeImage } from "./decodeImage.web";
import { reducedMotion } from "./MotionTiming.web";

export const choices = [
  ["corujas", "Corujas"],
  ["mar", "Mar aberto"],
  ["oliveiras", "Oliveiras"],
  ["ilhas", "Ilhas gregas"],
  ["lua", "Luar"],
  ["jardim", "Jardim"],
  ["ceramica", "Cerâmica"],
  ["aconchego", "Aconchego"],
  ["gatos", "Gatinhos"],
  ["limoes", "Pomar"],
] as const;
const key = "cori-pattern";
const update = new Set<() => void>();
type Pattern = (typeof choices)[number][0];
let current: Pattern = choices[0][0];

const valid = (value?: string | null) =>
  choices.find(([name]) => name === value)?.[0] ?? choices[0][0];
let pending: HTMLImageElement | undefined;
let transition: Promise<void> | undefined;

async function reveal(pattern: Pattern) {
  const root = document.documentElement;
  pending?.removeAttribute("src");
  pending = undefined;
  if (root.dataset.pattern === pattern) return;
  const image = new Image();
  pending = image;
  image.src = "/patterns/" + pattern + ".webp";
  // A new choice updates the swatch immediately. Coalesce rapid changes to
  // the latest one, keeping at most one outgoing mask behind the content.
  const [loaded] = await Promise.all([decodeImage(image), transition]);
  if (pending !== image) return;
  pending = undefined;
  if (!loaded) return;
  const previous = valid(root.dataset.pattern);
  root.dataset.pattern = pattern;
  if (document.hidden || reducedMotion()) return;
  const host = document.querySelector<HTMLElement>(
    ".co-office, .pt, .jr-shell, .co-journey, .da-choice, .co-login > section",
  );
  if (!host?.getAnimations) return;
  host.style.setProperty("--co-last-drawing", 'url("/patterns/' + previous + '.webp")');
  host.classList.add("co-redraw");
  const fades = host
    .getAnimations({ subtree: true })
    .filter((effect) => "animationName" in effect && effect.animationName === "co-wallpaper");
  transition = Promise.allSettled(fades.map((effect) => effect.finished)).then(() => {
    host.classList.remove("co-redraw");
    host.style.removeProperty("--co-last-drawing");
    transition = undefined;
  });
}

function apply(value: string | null) {
  current = valid(value);
  update.forEach((notify) => notify());
  void reveal(current);
}

if (typeof document !== "undefined") {
  try {
    current = valid(localStorage.getItem(key));
  } catch {
    current = choices[0][0];
  }
  document.documentElement.dataset.pattern = current;
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) apply(event.newValue);
  });
}

export const listen = (notify: () => void) => {
  update.add(notify);
  return () => {
    update.delete(notify);
  };
};
export const read = () => current;

export function choose(id: Pattern) {
  apply(id);
  try {
    localStorage.setItem(key, id);
  } catch {
    // Keep the in-memory choice if this browser disallows local storage.
  }
}
