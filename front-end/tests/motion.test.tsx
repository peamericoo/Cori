import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  cancelNavigation,
  durationMs,
  Presence,
  transitionContent,
} from "../src/features/office/Motion.web";

it("keeps the same motion timing after Expo minifies the stylesheet", () => {
  expect(durationMs(" 245ms ")).toBe(245);
  expect(durationMs(".245s")).toBe(245);
  expect(durationMs("0s")).toBe(0);
  expect(durationMs("")).toBe(200);
});

function browser() {
  const media = Object.assign(new EventTarget(), { matches: false });
  const page = Object.assign(new EventTarget(), {
    hidden: false,
    querySelector: () => null,
    documentElement: { classList: { add: jest.fn(), remove: jest.fn() } },
  });
  const properties = {
    window: new EventTarget(),
    innerHeight: 844,
    innerWidth: 390,
    document: page,
    matchMedia: () => media,
    KeyframeEffect: { prototype: { pseudoElement: null } },
    getComputedStyle: () => ({
      getPropertyValue: (name: string) => (name === "--co-panel" ? ".3s" : "200ms"),
    }),
  };
  const originals = Object.keys(properties).map((key) => ({
    key,
    descriptor: Object.getOwnPropertyDescriptor(globalThis, key),
  }));
  Object.assign(globalThis, properties);
  return {
    media,
    page,
    restore() {
      cancelNavigation();
      for (const { key, descriptor } of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    },
  };
}

it("keeps the dialog and backdrop together across reversals, stale events and reduced motion", async () => {
  const env = browser();
  const node = {
    tagName: "DIALOG",
    matches: () => true,
    classList: { contains: () => false },
    removeAttribute: jest.fn(),
    querySelectorAll: () => [],
    animate: jest.fn((frames: Keyframe[], options: KeyframeAnimationOptions) => ({
      frames,
      options,
      effect: { getComputedTiming: () => ({ progress: 0.5 }) },
      cancel: jest.fn(),
      onfinish: null as null | (() => void),
      finish: jest.fn(),
    })),
  };
  const effect = (i: number) => node.animate.mock.results[i].value;
  const closed = jest.fn();
  const view = (show: boolean) => (
    <Presence mode="panel" show={show} onExit={closed}>
      {show && <dialog />}
    </Presence>
  );
  let tree!: ReactTestRenderer;
  try {
    await act(async () => {
      tree = create(view(true), { createNodeMock: () => node });
    });
    expect(effect(0).options).toMatchObject({ duration: 300, fill: "both" });
    expect(effect(1).options).toMatchObject({
      duration: 300,
      fill: "both",
      pseudoElement: "::backdrop",
    });
    await act(async () => tree.update(view(false)));
    expect(tree.root.findByType("dialog").props.inert).toBe(true);
    expect(effect(2).frames[0].opacity).toBe(0.5);
    expect(effect(3).frames[0].opacity).toBe(0.5);
    expect(effect(2).options.duration).toBe(100);
    const obsolete = effect(2).onfinish;
    await act(async () => tree.update(view(true)));
    expect(tree.root.findByType("dialog").props.inert).toBeUndefined();
    expect(effect(4).frames[0].opacity).toBe(0.25);
    expect(effect(5).frames[0].opacity).toBe(0.25);
    await act(async () => {
      obsolete();
      effect(4).onfinish();
    });
    expect(closed).not.toHaveBeenCalled();

    await act(async () => tree.update(view(false)));
    await act(async () => {
      env.media.matches = true;
      env.media.dispatchEvent(new Event("change"));
    });
    expect(tree.toJSON()).toBeNull();
    expect(effect(6).finish).toHaveBeenCalledTimes(1);
    expect(effect(7).finish).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);

    await act(async () => tree.update(view(true)));
    await act(async () => tree.update(view(false)));
    expect(tree.toJSON()).toBeNull();
    expect(node.animate).toHaveBeenCalledTimes(8);
    expect(closed).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => tree?.unmount());
    env.restore();
  }
});

it.each(["replacement", "popstate", "pagehide", "cancel"])(
  "ignores a deferred view-transition update after %s",
  async (event) => {
    const env = browser();
    const former = jest.fn();
    const latest = jest.fn();
    const target = {
      isConnected: true,
      getBoundingClientRect: () => ({ top: 0, bottom: 844 }),
      querySelectorAll: () => [],
    } as unknown as HTMLElement;
    let deferred!: () => void;
    const skipTransition = jest.fn();
    Object.assign(env.page, {
      startViewTransition(update: () => void) {
        deferred = update;
        return { ready: Promise.resolve(), finished: Promise.resolve(), skipTransition };
      },
    });
    try {
      transitionContent(former, target);
      if (event === "replacement") transitionContent(latest, target);
      else if (event === "cancel") cancelNavigation();
      else window.dispatchEvent(new Event(event));

      expect(skipTransition).toHaveBeenCalledTimes(1);
      // The browser can still invoke this callback after skipTransition().
      deferred();
      await Promise.resolve();
      expect(former).not.toHaveBeenCalled();
      expect(latest).toHaveBeenCalledTimes(event === "replacement" ? 1 : 0);
      expect(env.page.documentElement.classList.remove).toHaveBeenCalledWith("co-transition");
    } finally {
      env.restore();
    }
  },
);
