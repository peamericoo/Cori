// Never let Web Speech choose a network service. Older implementations ignore unrecognized flags.
export type Recognition = {
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: (e: {
    resultIndex: number;
    results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }>;
  }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
};
export type Engine = {
  new (): Recognition;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
};
export async function localPortuguese(engine?: Engine) {
  if (!engine?.available || !("processLocally" in engine.prototype)) return null;
  const status = await engine.available({ langs: ["pt-BR"], processLocally: true });
  if (status !== "available") return null;
  const local = new engine();
  local.lang = "pt-BR";
  local.processLocally = true;
  if (local.processLocally !== true) return null;
  local.continuous = true;
  local.interimResults = true;
  return local;
}
export function punctuate(s: string) {
  const text = s
    .trim()
    .replace(/\s*\bponto de interrogação(?=\s|$)/giu, "? ")
    .replace(/\s*\bponto de exclamação(?=\s|$)/giu, "! ")
    .replace(/\s*\bponto final(?=\s|$)/giu, ". ")
    .replace(/\s*\bvírgula(?=\s|$)/giu, ", ")
    .replace(/\s+([,.?!])/gu, "$1")
    .replace(/ +/g, " ")
    .trim()
    .replace(
      /(^|[.!?] +)(\p{L})/gu,
      (_, before: string, ch: string) => before + ch.toLocaleUpperCase("pt-BR"),
    );
  return text && !/[.!?,;:…]$/.test(text) ? text + "." : text;
}
