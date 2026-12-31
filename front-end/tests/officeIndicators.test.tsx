import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Indicators } from "../src/features/office/Indicators.web";
import { appointmentsByStatus } from "../src/features/office/appointments";
import type { SessionAgendaItem } from "../src/features/sessions/api/types";

jest.mock("../src/features/office/indicators.css", () => ({}));
jest.mock("../src/features/office/ui.web", () => ({ Icon: () => null }));

function row(id: string, status: SessionAgendaItem["status"]): SessionAgendaItem {
  return {
    id,
    status,
    patientName: id,
    patientId: id,
    psychologistId: "test",
    locationMode: "online",
    scheduledStartAt: "2026-03-20T14:00:00Z",
    scheduledEndAt: "2026-03-20T14:50:00Z",
    confirmationTokenExpiresAt: "",
  };
}

it("staggered indicators pause on hover, focus, background, reduced motion and privacy", async () => {
  jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick"] });
  const cancelled = jest.fn();
  const caption = {
    animate: jest.fn((_: unknown, options: KeyframeAnimationOptions) => {
      const animation = {
        onfinish: null as (() => void) | null,
        cancel: () => {
          clearTimeout(timeout);
          cancelled();
        },
      };
      const timeout = setTimeout(() => animation.onfinish?.(), Number(options.duration));
      return animation;
    }),
  };
  const host = Object.assign(new EventTarget(), {
    matches: () => false,
    querySelectorAll: (selector: string) =>
      selector === ".mi-caption" ? [caption, caption, caption] : [],
  });
  const page = Object.assign(new EventTarget(), { hidden: false });
  const media = Object.assign(new EventTarget(), { matches: false });
  const disconnect = jest.fn();
  const select = jest.fn();
  const appointments = [
    row("A", "scheduled"),
    row("B", "scheduled"),
    row("C", "confirmed"),
    row("D", "confirmed"),
  ];
  let tree: ReactTestRenderer | undefined;
  const render = (privateNames = false, items = appointments) => (
    <Indicators
      groups={appointmentsByStatus(items)}
      tz="America/Sao_Paulo"
      privateNames={privateNames}
      selected={null}
      select={select}
      paused={false}
      loading={false}
    />
  );
  const names = () =>
    tree!.root
      .findAllByProps({ className: "mi-caption" })
      .map((entry) => entry.findAllByType("span")[1].children[0]);
  const advance = async (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });
  const emit = async (node: EventTarget, event: string) =>
    act(async () => {
      node.dispatchEvent(new Event(event));
    });
  Object.assign(globalThis, {
    document: page,
    getComputedStyle: () => ({
      getPropertyValue: (key: string) => (key === "--co-micro" ? "150ms" : ""),
    }),
    window: globalThis,
    matchMedia: () => media,
    IntersectionObserver: class {
      observe() {}
      disconnect = disconnect;
    },
  });
  try {
    await act(async () => {
      tree = create(render(), { createNodeMock: () => host });
    });
    expect(names()).toEqual(["A", "C", "A"]);
    await advance(3800);
    expect(names()).toEqual(["B", "C", "A"]);
    await advance(3200);
    expect(caption.animate).toHaveBeenCalledTimes(2);
    await emit(host, "pointerenter");
    expect(cancelled).toHaveBeenCalledTimes(1);
    await advance(15000);
    expect(names()).toEqual(["B", "C", "A"]);
    await emit(host, "pointerleave");
    await advance(3800);
    expect(names()).toEqual(["B", "D", "A"]);
    await emit(host, "focusin");
    expect(jest.getTimerCount()).toBe(0);
    await emit(host, "focusout");
    page.hidden = true;
    await emit(page, "visibilitychange");
    expect(jest.getTimerCount()).toBe(0);
    page.hidden = false;
    await emit(page, "visibilitychange");
    media.matches = true;
    await emit(media, "change");
    expect(jest.getTimerCount()).toBe(0);
    tree!.root.findAllByType("button")[2].props.onClick();
    expect(select).toHaveBeenCalledWith("Pendentes");
    media.matches = false;
    await emit(media, "change");
    await act(async () => tree!.update(render(true)));
    expect(names()).toEqual(["Paciente", "Paciente", "Paciente"]);
    expect(jest.getTimerCount()).toBe(0);
    await act(async () => tree!.update(render(false, appointments.slice(0, 1))));
    expect(names()).toEqual(["A", "Nenhuma", "A"]);
    expect(jest.getTimerCount()).toBe(0);
    expect(disconnect).toHaveBeenCalled();
  } finally {
    await act(async () => tree?.unmount());
    for (const name of [
      "document",
      "window",
      "matchMedia",
      "IntersectionObserver",
      "getComputedStyle",
    ])
      Reflect.deleteProperty(globalThis, name);
    jest.useRealTimers();
  }
});
