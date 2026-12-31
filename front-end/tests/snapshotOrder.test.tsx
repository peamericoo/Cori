import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useResource } from "../src/features/office/ui.web";
import { notificationsStore } from "../src/features/notifications/store/notificationsStore";

jest.mock("../src/features/office/office.css", () => ({}));
jest.mock("../src/features/office/surface.css", () => ({}));
jest.mock("../src/features/office/landscape.css", () => ({}));
jest.mock("../src/features/auth/store/authStore", () => {
  let tokens: { accessToken: string } | null = null;
  const listeners = new Set<() => void>();
  return {
    authStore: {
      getState: () => ({ tokens }),
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    session(value: string | null) {
      tokens = value === null ? null : { accessToken: value };
      listeners.forEach((fn) => fn());
    },
  };
});
jest.mock("../src/features/auth/hooks/useAuthStore", () => ({}));
jest.mock("../src/features/realtime/hooks/useRealtimeStore", () => ({
  useRealtimeStore: () => null,
}));

it("keeps the authoritative snapshot when an old signal and a delayed response follow a new one", async () => {
  const events = new EventTarget();
  Object.assign(globalThis, { window: events, document: events });
  const resolvers: ((v: string) => void)[] = [];
  const load = () => new Promise<string>((resolve) => resolvers.push(resolve));
  let current: string | undefined;
  let component: ReactTestRenderer | undefined;
  function State() {
    current = useResource(load).data;
    return null;
  }
  const notify = (id: string, day: string) =>
    notificationsStore.actions.pushNotification({
      id,
      title: "Alteração",
      body: "",
      createdAt: day,
    });
  try {
    await act(async () => {
      component = create(<State />);
    });
    await act(async () => {
      notify("new", "2026-03-10");
    });
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      resolvers[1]("confirmed");
    });
    await act(async () => {
      resolvers[0]("scheduled");
    });
    expect(current).toBe("confirmed");
    await act(async () => {
      notify("new", "2026-03-10");
    });
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      notify("old", "2026-03-01");
    });
    expect(current).toBe("confirmed");
    expect(resolvers).toHaveLength(3);
    await act(async () => {
      resolvers[2]("confirmed");
    });
    expect(current).toBe("confirmed");
  } finally {
    await act(async () => {
      component?.unmount();
    });
    notificationsStore.actions.clear();
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  }
});

it("reopens a list before revalidation and forgets it between sessions", async () => {
  const { session } = jest.requireMock("../src/features/auth/store/authStore");
  let current: string | undefined;
  let component: ReactTestRenderer | undefined;
  const never = () => new Promise<string>(() => {});
  function State({ load }: { load: () => Promise<string> }) {
    current = useResource(load, false, "directory").data;
    return null;
  }
  async function open(load: () => Promise<string>) {
    await act(async () => {
      component?.unmount();
    });
    await act(async () => {
      component = create(<State load={load} />);
    });
  }
  try {
    session("synthetic session A");
    await open(async () => "synthetic row");
    expect(current).toBe("synthetic row");
    await open(never);
    expect(current).toBe("synthetic row");
    session(null);
    session("synthetic session B");
    await open(never);
    expect(current).toBeUndefined();
  } finally {
    session(null);
    await act(async () => {
      component?.unmount();
    });
  }
});

it("keeps a saved payment ahead of older reads without sharing the change across sessions", async () => {
  const { session } = jest.requireMock("../src/features/auth/store/authStore");
  let resource!: ReturnType<typeof useResource<string>>;
  let complete!: (state: string) => void;
  const load = () =>
    new Promise<string>((resolve) => {
      complete = resolve;
    });
  function State() {
    resource = useResource(load, false, "finance");
    return null;
  }
  let tree: ReactTestRenderer | undefined;
  async function open() {
    await act(async () => {
      tree?.unmount();
    });
    await act(async () => {
      tree = create(<State />);
    });
  }
  try {
    session("synthetic session A");
    await open();
    await act(async () => {
      complete("pending");
    });
    await act(async () => {
      resource.retry();
    });
    const save = resource.update;
    await act(async () => {
      save((previous) => (previous === "pending" ? "paid" : previous));
    });
    await act(async () => {
      complete("pending");
    });
    expect(resource.data).toBe("paid");
    await open();
    expect(resource.data).toBe("paid");
    session("synthetic session B");
    await act(async () => {
      save(() => "wrong owner");
    });
    await open();
    expect(resource.data).toBeUndefined();
  } finally {
    session(null);
    await act(async () => {
      tree?.unmount();
    });
  }
});
