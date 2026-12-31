import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { durationMs, Presence } from "../src/features/office/Motion.web";

it("keeps the same motion timing after Expo minifies the stylesheet", () => {
  expect(durationMs(" 245ms ")).toBe(245);
  expect(durationMs(".245s")).toBe(245);
  expect(durationMs("0s")).toBe(0);
  expect(durationMs("")).toBe(200);
});

it("keeps a closing panel inert, reverses an interrupt and ends on reduced motion", async () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  const events = Object.assign(new EventTarget(), { hidden: false });
  const node = { animate: jest.fn() };
  const motion = {
    effect: { target: node },
    playState: "running",
    reverse: jest.fn(),
    cancel: jest.fn(),
    onfinish: null as null | (() => void),
    finish: jest.fn((): void => motion.onfinish?.()),
  };
  node.animate.mockReturnValue(motion);
  Object.assign(globalThis, {
    document: events,
    matchMedia: () => media,
    getComputedStyle: () => ({
      getPropertyValue: (name: string) => (name === "--co-panel" ? ".245s" : ""),
    }),
  });
  const closed = jest.fn();
  const view = (show: boolean) => (
    <Presence mode="panel" show={show} onExit={closed}>
      {show && <aside />}
    </Presence>
  );
  let tree!: ReactTestRenderer;
  try {
    await act(async () => {
      tree = create(view(true), { createNodeMock: () => node });
    });
    expect(node.animate).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ duration: 245 }),
    );
    await act(async () => {
      tree.update(view(false));
    });
    expect(tree.root.findByType("aside").props.inert).toBe(true);
    await act(async () => {
      tree.update(view(true));
    });
    expect(tree.root.findByType("aside").props.inert).toBeUndefined();
    expect(motion.reverse).toHaveBeenCalledTimes(2);
    await act(async () => {
      motion.onfinish?.();
    });
    expect(closed).not.toHaveBeenCalled();
    await act(async () => {
      tree.update(view(false));
    });
    expect(node.animate).toHaveBeenCalledTimes(2);
    await act(async () => {
      media.matches = true;
      media.dispatchEvent(new Event("change"));
    });
    expect(tree.toJSON()).toBeNull();
    expect(motion.finish).toHaveBeenCalledTimes(1);
    expect(closed).toHaveBeenCalledTimes(1);
    await act(async () => {
      tree.update(view(true));
    });
    await act(async () => {
      tree.update(view(false));
    });
    expect(tree.toJSON()).toBeNull();
    expect(node.animate).toHaveBeenCalledTimes(2);
    expect(closed).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => {
      tree?.unmount();
    });
    for (const property of ["document", "matchMedia", "getComputedStyle"])
      Reflect.deleteProperty(globalThis, property);
  }
});
