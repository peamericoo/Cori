// Start and duration in the local PCM file. Each cue ends in a silent gap.
const ranges = { owl: [0.05, 1.12], hello: [0, 0.7], step: [1, 0.26], saved: [2, 0.72] } as const;
type Cue = keyof typeof ranges;
const initial = { enabled: false, level: 55, unavailable: false };
let state = initial;
const listeners = new Set<() => void>();
let engine: AudioContext | undefined;
let recordings: Partial<Record<"cori" | "owl", Promise<AudioBuffer>>> = {};
let playing: AudioBufferSourceNode | undefined;
let gain: GainNode | undefined;
let sequence = 0;

function update(next: typeof state) {
  state = next;
  listeners.forEach((listener) => listener());
}
export const readSound = () => state;
export function subscribeSound(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function stop() {
  sequence++;
  if (playing) {
    playing.stop();
    playing.disconnect();
  }
  playing = undefined;
}
function leaveForeground() {
  if (document.hidden) stop();
}

export function resetSound() {
  stop();
  if (typeof document !== "undefined")
    document.removeEventListener("visibilitychange", leaveForeground);
  if (engine && engine.state !== "closed") void engine.close().catch(() => {});
  engine = undefined;
  gain = undefined;
  recordings = {};
  if (state !== initial) update(initial);
}

export function setLevel(level: number) {
  if (!Number.isFinite(level)) return;
  const value = Math.min(100, Math.max(0, Math.round(level)));
  update({ ...state, level: value });
  if (gain) gain.gain.value = value / 100;
  if (!value) stop();
}

export function switchSound(enabled: boolean) {
  stop();
  update({ ...state, enabled, unavailable: false });
  if (enabled) void cue("hello");
}

export async function cue(name: Cue, preview = false) {
  if (
    (!state.enabled && !preview) ||
    !state.level ||
    typeof document === "undefined" ||
    document.hidden
  )
    return;
  stop();
  const ticket = sequence;
  try {
    if (!engine) {
      engine = new AudioContext();
      gain = engine.createGain();
      gain.gain.value = state.level / 100;
      gain.connect(engine.destination);
      document.addEventListener("visibilitychange", leaveForeground);
    }
    const ctx = engine;
    if (ctx.state !== "running") await ctx.resume();
    if (sequence !== ticket) return;
    const asset = name === "owl" ? "owl" : "cori";
    recordings[asset] ??= fetch("/sounds/" + asset + ".wav", {
      credentials: "omit",
      redirect: "error",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return ctx.decodeAudioData(await response.arrayBuffer());
      })
      .catch((error: unknown) => {
        if (engine === ctx) delete recordings[asset];
        throw error;
      });
    const buffer = await recordings[asset];
    if (sequence !== ticket || document.hidden || !gain || ctx.state !== "running") return;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(gain);
    node.onended = () => {
      node.disconnect();
      if (playing === node) playing = undefined;
    };
    node.start(0, ...ranges[name]);
    playing = node;
    if (state.unavailable) update({ ...state, unavailable: false });
  } catch {
    if (sequence === ticket) {
      resetSound();
      update({ ...state, unavailable: true });
    }
  }
}
