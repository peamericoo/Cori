import { AuthApiError, type AuthApiClient } from "../src/features/auth/api/authApiClient";
import type { DeviceAccessClient } from "../src/features/auth/api/deviceAccess";
import {
  createAuthStore,
  type AuthStoreDependencies,
} from "../src/features/auth/store/createAuthStore";
import type { DevicePreference } from "../src/features/auth/storage/devicePreference";

const password = { email: "local@example.test", password: "synthetic" };
const temporary = {
  accessToken: "access",
  refreshToken: "refresh",
  accessExpiresIn: 100,
  refreshExpiresIn: 200,
};
const remembered = { ...temporary, accessToken: "via-cookie", refreshToken: null };
function setup(role: "professional" | "patient" = "patient", preference: DevicePreference = null) {
  const api: jest.Mocked<DeviceAccessClient> = {
    remember: jest.fn().mockResolvedValue(remembered),
    resume: jest.fn().mockResolvedValue(remembered),
    forget: jest.fn().mockResolvedValue({ success: true }),
    loginWithPasskey: jest.fn().mockResolvedValue(temporary),
    registerPasskey: jest.fn().mockResolvedValue({ id: "credential" }),
    listPasskeys: jest.fn(),
    removePasskey: jest.fn(),
  };
  const auth: jest.Mocked<AuthApiClient> = {
    login: jest.fn().mockResolvedValue(temporary),
    refresh: jest.fn().mockResolvedValue(temporary),
    logout: jest.fn().mockResolvedValue({ success: true }),
    identity: jest.fn().mockResolvedValue({ user_id: "account", role }),
    me: jest.fn().mockResolvedValue({ userId: "account", psychologistId: "practice" }),
  };
  let onChange: (() => void) | null = null;
  const storage = { save: jest.fn(), load: jest.fn().mockResolvedValue(null), clear: jest.fn() };
  const device: NonNullable<AuthStoreDependencies["device"]> = {
    api,
    read: () => preference,
    write: jest.fn((value) => {
      preference = value;
      return true;
    }),
    listen(listener) {
      onChange = listener;
      return () => {
        onChange = null;
      };
    },
    lock: (task) => task(),
  };
  const create = () => createAuthStore({ apiClient: auth, storage, device });
  return {
    auth,
    api,
    device,
    storage,
    store: create(),
    reopen: create,
    notify: () => onChange?.(),
  };
}

it.each(["professional", "patient"] as const)(
  "offers the choice after password entry for %s without storing a temporary choice",
  async (role) => {
    const { store, device, api, reopen } = setup(role);
    await store.actions.login(password);
    expect(store.getState()).toMatchObject({ status: "authenticated", chooseSignIn: true });
    store.actions.skipChoice();
    expect(store.getState().chooseSignIn).toBe(false);
    expect(device.write).not.toHaveBeenCalled();
    const next = reopen();
    await next.actions.hydrate();
    expect(next.getState().status).toBe("anonymous");
    expect(api.resume).not.toHaveBeenCalled();
  },
);

it("leaves password access usable after cancellation, then registers and requires an explicit passkey login", async () => {
  const { store, device, api, reopen, auth } = setup();
  await store.actions.login(password);
  api.registerPasskey.mockRejectedValueOnce({ name: "NotAllowedError" });
  await expect(store.actions.registerPasskey()).rejects.toMatchObject({ name: "NotAllowedError" });
  expect(store.getState().chooseSignIn).toBe(true);
  expect(device.write).not.toHaveBeenCalled();
  await store.actions.registerPasskey();
  expect(device.read()).toBe("passkey");
  expect(store.getState().chooseSignIn).toBe(false);
  await store.actions.logout();
  const next = reopen();
  await next.actions.hydrate();
  expect(api.loginWithPasskey).not.toHaveBeenCalled();
  expect(api.resume).not.toHaveBeenCalled();
  await next.actions.loginWithPasskey();
  expect(api.loginWithPasskey).toHaveBeenCalledTimes(1);
  expect(auth.login).toHaveBeenCalledTimes(1);
  expect(auth.me).not.toHaveBeenCalled();
  expect(next.getState()).toMatchObject({ role: "patient", chooseSignIn: false });
});

it("never marks a failed credential or canceled login as signed in", async () => {
  const { store, device, api, auth } = setup();
  api.loginWithPasskey.mockRejectedValueOnce({ name: "NotAllowedError" });
  await expect(store.actions.loginWithPasskey()).rejects.toBeDefined();
  expect(store.getState()).toMatchObject({ status: "anonymous", tokens: null, loading: false });
  expect(store.getState().error).toContain("cancelada");
  expect(auth.identity).not.toHaveBeenCalled();
  expect(device.write).not.toHaveBeenCalled();
});

it("rotates to cookie mode, resumes using the validated identity, and ends the browser session on logout", async () => {
  const { store, device, api, auth, reopen } = setup("professional");
  await store.actions.login(password);
  const consent = store.actions.enableAutomatic();
  store.actions.invalidate("access");
  await consent;
  expect(api.remember).toHaveBeenCalledWith("access", "refresh");
  expect(device.read()).toBe("automatic");
  expect(store.getState()).toMatchObject({
    chooseSignIn: false,
    role: "psychologist",
    tokens: remembered,
  });
  const next = reopen();
  await next.actions.hydrate();
  expect(next.getState()).toMatchObject({ role: "psychologist", tokens: remembered });
  await Promise.all([next.actions.refreshSession(), next.actions.refreshSession()]);
  expect(api.resume).toHaveBeenCalledTimes(2);
  expect(auth.refresh).not.toHaveBeenCalled();
  expect(auth.me).toHaveBeenCalledTimes(4);
  await next.actions.logout();
  expect(api.forget).toHaveBeenCalledTimes(1);
  expect(auth.logout).not.toHaveBeenCalled();
  expect(device.read()).toBeNull();
});

it("blocks cookie revival during a failed logout, after reload, and during a later reconnection", async () => {
  const { store, device, api, reopen, notify } = setup("patient", "automatic");
  await store.actions.hydrate();
  api.forget
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockRejectedValueOnce(new TypeError("offline"));
  const exit = store.actions.logout();
  expect(device.read()).toBe("forget");
  expect(store.getState().tokens).toBeNull();
  await exit;
  const next = reopen();
  const stop = next.actions.watchDevice();
  await next.actions.hydrate();
  expect(next.getState()).toMatchObject({ status: "anonymous", logoutUnconfirmed: true });
  notify();
  await new Promise((r) => setTimeout(r, 0));
  expect(device.read()).toBeNull();
  expect(api.resume).toHaveBeenCalledTimes(1);
  expect(next.getState()).toMatchObject({ status: "anonymous", logoutUnconfirmed: false });
  stop();
});

it("prevents a late cookie response from reopening the account after sign-out", async () => {
  const { store, device, api } = setup("patient", "automatic");
  let finish!: (value: typeof remembered) => void;
  api.resume.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const entry = store.actions.hydrate();
  await Promise.resolve();
  await store.actions.logout();
  finish(remembered);
  await entry;
  expect(store.getState()).toMatchObject({ status: "anonymous", tokens: null });
  expect(device.read()).not.toBe("automatic");
});

it("does not revoke another tab's rotated cookie on a stale websocket event", async () => {
  const { store, device, api } = setup("patient", "automatic");
  await store.actions.hydrate();
  store.actions.invalidate("via-cookie");
  expect(store.getState().tokens).toBeNull();
  expect(api.forget).not.toHaveBeenCalled();
  expect(device.read()).toBe("automatic");
});

it("rejects a changed account on automatic refresh", async () => {
  const { store, auth } = setup("patient", "automatic");
  await store.actions.hydrate();
  auth.identity.mockResolvedValueOnce({ user_id: "other", role: "patient" });
  await expect(store.actions.refreshSession()).rejects.toThrow();
  expect(store.getState().status).toBe("anonymous");
});

it("does not attempt cookie exchange when the browser blocks saving preferences", async () => {
  const { store, device, api } = setup();
  await store.actions.login(password);
  device.write = jest.fn(() => false);
  await expect(store.actions.enableAutomatic()).rejects.toThrow();
  expect(api.remember).not.toHaveBeenCalled();
  expect(store.getState()).toMatchObject({
    status: "authenticated",
    tokens: temporary,
    chooseSignIn: true,
  });
});

it("does not repeatedly try to resume an expired cookie", async () => {
  const { store, device, api, reopen } = setup("patient", "automatic");
  api.resume.mockRejectedValueOnce(new AuthApiError("Sessão encerrada.", 401));
  await store.actions.hydrate();
  expect(store.getState().status).toBe("anonymous");
  expect(device.read()).toBeNull();
  await reopen().actions.hydrate();
  expect(api.resume).toHaveBeenCalledTimes(1);
});

it("blocks every automatic session on offline exit until the browser sends the pending logout", async () => {
  const navigatorBefore = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const connectivity = { onLine: true };
  Object.defineProperty(globalThis, "navigator", { value: connectivity, configurable: true });
  try {
    const { store, reopen, device, notify, api } = setup("patient", "automatic");
    const sibling = reopen();
    await store.actions.hydrate();
    await sibling.actions.hydrate();
    const stop = sibling.actions.watchDevice();
    connectivity.onLine = false;
    await store.actions.logout();
    notify();
    expect(sibling.getState()).toMatchObject({ tokens: null, status: "anonymous" });
    stop();
    const cold = reopen();
    const detach = cold.actions.watchDevice();
    await cold.actions.hydrate();
    expect(device.read()).toBe("forget");
    expect(api.forget).not.toHaveBeenCalled();
    expect(api.resume).toHaveBeenCalledTimes(2);
    connectivity.onLine = true;
    notify();
    await new Promise((r) => setTimeout(r, 0));
    expect(device.read()).toBeNull();
    expect(api.forget).toHaveBeenCalledTimes(1);
    expect(cold.getState()).toMatchObject({
      tokens: null,
      status: "anonymous",
      logoutUnconfirmed: false,
    });
    detach();
  } finally {
    if (navigatorBefore) Object.defineProperty(globalThis, "navigator", navigatorBefore);
    else Reflect.deleteProperty(globalThis, "navigator");
  }
});
