import { cue, readSound, resetSound, setLevel, switchSound } from "../src/features/sounds/cues";

const start = jest.fn(),
  stop = jest.fn(),
  download = jest.fn();
const listeners = new Map<string, () => void>();
const screen = {
  hidden: false,
  addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
  removeEventListener: (name: string) => listeners.delete(name),
};
const previous = globalThis.fetch;
const response = { ok: true, arrayBuffer: async () => new ArrayBuffer(4) };
beforeEach(() => {
  screen.hidden = false;
  download.mockReset().mockResolvedValue(response);
  Object.assign(globalThis, {
    document: screen,
    fetch: download,
    AudioContext: class {
      state = "running";
      createGain() {
        return { gain: { value: 0 }, connect: jest.fn() };
      }
      createBufferSource() {
        return { connect: jest.fn(), start, stop, disconnect: jest.fn() };
      }
      decodeAudioData() {
        return Promise.resolve({ duration: 2.75 });
      }
      async close() {}
    },
  });
});
afterEach(() => {
  resetSound();
  Reflect.deleteProperty(globalThis, "document");
  Reflect.deleteProperty(globalThis, "AudioContext");
  globalThis.fetch = previous;
});
it("is silent by default, preview does not enable feedback and sends no credentials", async () => {
  await cue("saved");
  expect(download).not.toHaveBeenCalled();
  await cue("saved", true);
  expect(download).toHaveBeenCalledWith("/sounds/cori.wav", {
    credentials: "omit",
    redirect: "error",
  });
  expect(start).toHaveBeenCalledWith(0, 2, 0.72);
  expect(readSound().enabled).toBe(false);
  setLevel(0);
  await cue("hello", true);
  expect(start).toHaveBeenCalledTimes(1);
});
it("stops when hidden, drops background and muted events and clears choices on logout", async () => {
  switchSound(true);
  await cue("step");
  expect(start).toHaveBeenCalledTimes(1);
  screen.hidden = true;
  listeners.get("visibilitychange")?.();
  expect(stop).toHaveBeenCalledTimes(1);
  await cue("saved");
  screen.hidden = false;
  switchSound(false);
  await cue("saved");
  expect(start).toHaveBeenCalledTimes(1);
  setLevel(25);
  resetSound();
  expect(readSound()).toMatchObject({ enabled: false, level: 55 });
  expect(listeners.size).toBe(0);
});
it("drops a late response if the user turns off sound", async () => {
  let finish!: (value: typeof response) => void;
  download.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const pending = cue("hello", true);
  switchSound(false);
  finish(response);
  await pending;
  expect(start).not.toHaveBeenCalled();
});
it("handles unavailable audio without blocking work and permits another preview", async () => {
  download.mockRejectedValueOnce(new Error("offline"));
  await cue("saved", true);
  expect(readSound()).toMatchObject({ unavailable: true, enabled: false });
  expect(start).not.toHaveBeenCalled();
  await cue("step", true);
  expect(start).toHaveBeenCalledTimes(1);
  expect(readSound().unavailable).toBe(false);
});
