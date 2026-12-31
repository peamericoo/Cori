import { createRef } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Icon } from "../src/shared/ui/Icon.web";
import { iconParts, symbols, type IconHandle, type IconName } from "../src/shared/ui/animateIcons";

it("provides every semantic name with a drawable local vector and a motion layer", () => {
  for (const name of Object.keys(symbols) as IconName[]) {
    const parts = iconParts(name);
    expect(parts.some(([, variant]) => variant)).toBe(true);
    for (const [path] of parts) expect(path).toMatch(/^M[0-9., a-z-]+$/i);
  }
  expect(iconParts("calendar")).toBe(iconParts("calendar-outline"));
  expect(iconParts("checkmark-circle")[1][1]).toBe("draw");
});

it("replays on activation, focus and repeated clicks, skips cancelled pans and honors reduced motion", async () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  const host = Object.assign(new EventTarget(), { matches: () => true });
  const cancel = jest.fn();
  const animate = jest.fn(() => ({ cancel }));
  const target = {
    animate,
    children: [{ animate }, { animate }],
    closest: (selector: string) => (selector.includes("button,a") ? host : null),
    getClientRects: () => [{}],
  };
  const ref = createRef<IconHandle>();
  let tree: ReactTestRenderer | undefined;
  Object.assign(globalThis, {
    document: { hidden: false },
    matchMedia: () => media,
  });
  try {
    await act(async () => {
      tree = create(<Icon name="wallet" ref={ref} />, { createNodeMock: () => target });
    });
    expect(tree!.root.findByType("span").props["aria-hidden"]).toBe(true);
    host.dispatchEvent(Object.assign(new Event("pointerenter"), { pointerType: "touch" }));
    host.dispatchEvent(new Event("pointercancel"));
    expect(animate).not.toHaveBeenCalled();
    host.dispatchEvent(Object.assign(new Event("pointerenter"), { pointerType: "mouse" }));
    host.dispatchEvent(new Event("focusin"));
    host.dispatchEvent(new Event("click"));
    host.dispatchEvent(new Event("click"));
    expect(animate).toHaveBeenCalledTimes(4);
    expect(cancel).toHaveBeenCalledTimes(3);
    await act(async () => tree!.update(<Icon name="wallet" ref={ref} active label="Financeiro" />));
    expect(tree!.root.findByType("span").props["aria-label"]).toBe("Financeiro");
    expect(animate).toHaveBeenCalledTimes(5);
    ref.current!.stopAnimation();
    ref.current!.startAnimation();
    expect(cancel).toHaveBeenCalledTimes(5);
    media.matches = true;
    media.dispatchEvent(new Event("change"));
    expect(cancel).toHaveBeenCalledTimes(6);
    host.dispatchEvent(new Event("click"));
    ref.current!.startAnimation();
    expect(animate).toHaveBeenCalledTimes(6);
  } finally {
    await act(async () => tree?.unmount());
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, "matchMedia");
  }
});
