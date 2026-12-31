import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function setup() {
  type WorkerEvent = {
    waitUntil: (pending: Promise<unknown>) => void;
    data?: unknown;
    notification?: { close: () => void; data?: unknown };
  };
  const handlers: Record<string, (event: WorkerEvent) => void> = {};
  const client = {
    registration: { showNotification: jest.fn().mockResolvedValue(undefined) },
    clients: {
      matchAll: jest.fn().mockResolvedValue([]),
      openWindow: jest.fn().mockResolvedValue(undefined),
    },
    addEventListener: (name: string, callback: (event: WorkerEvent) => void) => {
      handlers[name] = callback;
    },
  };
  runInNewContext(readFileSync("public/sw.js", "utf8"), { self: client });
  return { client, handlers };
}

describe("PWA notification privacy", () => {
  it("ignores untrusted text and external destinations", async () => {
    const { client, handlers } = setup();
    const waitUntil = jest.fn();
    const data = { json: jest.fn(() => ({ body: "synthetic", url: "https://example.test/" })) };
    handlers.push({ waitUntil, data });
    expect(client.registration.showNotification).toHaveBeenCalledWith("Cori", {
      body: "Você tem uma atualização no Cori.",
      icon: "/icons/cori-192.png",
      lang: "pt-BR",
      tag: "cori-inbox",
      data: { notice: "inbox" },
    });
    expect(data.json).toHaveBeenCalledTimes(1);
    const notification = { close: jest.fn() };
    handlers.notificationclick({ waitUntil, notification });
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
    expect(client.clients.openWindow).toHaveBeenCalledWith("/#aviso=inbox");
    expect(notification.close).toHaveBeenCalledTimes(1);
    expect(waitUntil).toHaveBeenCalledTimes(2);
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
  });
  it("carries only a delivery reference to a cold start and rejects malformed IDs", async () => {
    const { client, handlers } = setup();
    const notice = "cd696406-f21e-4819-b412-115c5d33feb1";
    const waitUntil = jest.fn();
    handlers.push({
      waitUntil,
      data: {
        json: () => ({ kind: "refresh", notice, body: "synthetic", url: "https://example.test" }),
      },
    });
    const options = client.registration.showNotification.mock.calls[0][1];
    expect(options.data).toEqual({ notice });
    expect(JSON.stringify(options)).not.toContain("synthetic");
    for (const data of [options.data, { notice: notice + "?token=bad" }]) {
      handlers.notificationclick({ waitUntil, notification: { close: jest.fn(), data } });
    }
    await Promise.all(waitUntil.mock.calls.map(([promise]) => promise));
    expect(client.clients.openWindow.mock.calls).toEqual([
      ["/#aviso=" + notice],
      ["/#aviso=inbox"],
    ]);
  });
  it("registers opaque PNG icons of the declared dimensions and independent start URL", () => {
    const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
    expect(manifest).toMatchObject({ id: "/", start_url: "/", scope: "/", display: "standalone" });
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sizes: "192x192", purpose: "any" }),
        expect.objectContaining({ sizes: "512x512", purpose: "any" }),
        expect.objectContaining({ sizes: "512x512", purpose: "maskable" }),
      ]),
    );
    for (const icon of manifest.icons) {
      const bytes = readFileSync("public" + icon.src);
      expect(bytes.subarray(1, 4).toString()).toBe("PNG");
      expect(bytes.readUInt32BE(16) + "x" + bytes.readUInt32BE(20)).toBe(icon.sizes);
      expect(bytes[25]).toBe(2);
    }
  });
});

describe("legacy deep links", () => {
  function openLink(path: string) {
    const context = {
      location: { href: "https://test.invalid" + path },
      history: { replaceState: jest.fn() },
      setTimeout: jest.fn(),
      coriReadLink: undefined as undefined | ((path: string) => string | undefined),
    };
    runInNewContext(readFileSync("public/link-entry.js", "utf8"), {
      window: context,
      URL,
      URLSearchParams,
    });
    return context;
  }
  it.each(["?", "#"])(
    "removes the %s code before router bootstrap and restricts the recipient",
    (separator) => {
      const win = openLink("/paciente/sessoes" + separator + "token=synthetic");
      expect(win.history.replaceState).toHaveBeenCalledWith(null, "", "/paciente/sessoes");
      expect(win.coriReadLink?.("/paciente/inbox")).toBeUndefined();
      expect(win.coriReadLink?.("/paciente/sessoes")).toBe("synthetic");
      win.setTimeout.mock.calls[0][0]();
      expect(win.coriReadLink).toBeUndefined();
    },
  );
  it("discards ambiguous inputs, preserving non-secret parameters", () => {
    const win = openLink("/paciente/inbox?token=first&theme=dark#token=second");
    expect(win.history.replaceState).toHaveBeenCalledWith(null, "", "/paciente/inbox?theme=dark");
    expect(win.coriReadLink).toBeUndefined();
  });
});
