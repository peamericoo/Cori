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

function apply(value: string | null) {
  current = choices.find(([name]) => name === value)?.[0] ?? choices[0][0];
  document.documentElement.dataset.pattern = current;
  update.forEach((notify) => notify());
}

if (typeof document !== "undefined") {
  try {
    apply(localStorage.getItem(key));
  } catch {
    apply(null);
  }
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
