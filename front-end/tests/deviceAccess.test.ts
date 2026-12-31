import { createDeviceAccess } from "../src/features/auth/api/deviceAccess";
import { supportsPasskeys } from "../src/features/auth/api/passkeys";
import {
  readDevicePreference,
  writeDevicePreference,
} from "../src/features/auth/storage/devicePreference";

function mockFetch(...responses: unknown[]) {
  return jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(
    async () =>
      ({
        ok: true,
        text: async () => JSON.stringify(responses.shift()),
      }) as Response,
  );
}

const globals = new Map<string, PropertyDescriptor | undefined>();
function install(name: string, value: unknown) {
  if (!globals.has(name)) globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true });
}
afterEach(() => {
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
});

it("keeps cookies scoped to remember, resume and forget, without exposing a refresh credential", async () => {
  const response = {
    access_token: "current",
    refresh_token: "never expose",
    access_expires_in: 30,
    refresh_expires_in: 60,
  };
  const fetch = mockFetch(response, response, { success: true });
  const api = createDeviceAccess("https://example.test/", fetch);
  expect((await api.remember("bearer", "temporary")).refreshToken).toBeNull();
  expect((await api.resume()).refreshToken).toBeNull();
  await api.forget();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "https://example.test/auth/remember",
    "https://example.test/auth/resume",
    "https://example.test/auth/forget",
  ]);
  for (const [, options] of fetch.mock.calls)
    expect(options).toMatchObject({
      method: "POST",
      credentials: "include",
      cache: "no-store",
      redirect: "error",
    });
  expect(fetch.mock.calls[0][1]).toMatchObject({
    body: '{"refresh_token":"temporary"}',
    headers: { Authorization: "Bearer bearer" },
  });
  for (const [, options] of fetch.mock.calls.slice(1)) {
    expect(options?.body).toBe("{}");
    expect(options?.headers).not.toHaveProperty("Authorization");
  }
});

it("requires a verified, discoverable key and submits only WebAuthn JSON for passwordless sign-in", async () => {
  class Key {
    static parseCreationOptionsFromJSON = jest.fn(() => ({}));
    static parseRequestOptionsFromJSON = jest.fn(() => ({}));
    toJSON() {
      return { type: "public-key", id: "credential" };
    }
  }
  const credentials = {
    create: jest.fn().mockResolvedValue(new Key()),
    get: jest.fn().mockResolvedValue(new Key()),
  };
  install("window", { isSecureContext: true });
  install("PublicKeyCredential", Key);
  install("navigator", { credentials });
  expect(supportsPasskeys()).toBe(true);
  const options = { challenge_id: "intent", publicKey: { challenge: "resolvable" } };
  const fetch = mockFetch(
    options,
    { id: "record" },
    options,
    { access_token: "short", refresh_token: "memory" },
    [],
    { success: true, current_revoked: true },
  );
  const api = createDeviceAccess("https://example.test", fetch);
  await api.registerPasskey("current");
  await api.loginWithPasskey();
  await api.listPasskeys("current");
  await api.removePasskey("current", "record");
  expect(credentials.create.mock.calls[0][0].publicKey.authenticatorSelection).toMatchObject({
    userVerification: "required",
    residentKey: "required",
  });
  expect(credentials.get.mock.calls[0][0].publicKey.userVerification).toBe("required");
  expect(fetch.mock.calls.map(([url]) => String(url).split("/passkeys")[1])).toEqual([
    "/register/options",
    "/register/verify",
    "/login/options",
    "/login/verify",
    "",
    "/record",
  ]);
  for (const [index, [, options]] of fetch.mock.calls.entries()) {
    expect(options).toMatchObject({ credentials: "omit", cache: "no-store", redirect: "error" });
    if ([2, 3].includes(index)) expect(options?.headers).not.toHaveProperty("Authorization");
    else expect(options?.headers).toMatchObject({ Authorization: "Bearer current" });
  }
  expect(fetch.mock.calls[2][1]?.body).toBe("{}");
  expect(JSON.parse(String(fetch.mock.calls[3][1]?.body))).toEqual({
    challenge_id: "intent",
    credential: { type: "public-key", id: "credential" },
  });
  expect(fetch.mock.calls[5][1]?.method).toBe("DELETE");
});

it("works with the original binary WebAuthn API without user identifiers in login options", async () => {
  class Key {
    type = "public-key";
    id = "_w";
    rawId = new Uint8Array([255]).buffer;
    response = {
      clientDataJSON: new ArrayBuffer(1),
      signature: new Uint8Array([255]).buffer,
      authenticatorData: new ArrayBuffer(1),
      userHandle: null,
    };
    getClientExtensionResults() {
      return {};
    }
  }
  const get = jest.fn().mockResolvedValue(new Key());
  install("PublicKeyCredential", Key);
  install("AuthenticatorAttestationResponse", class {});
  install("navigator", { credentials: { get } });
  const fetch = mockFetch(
    { challenge_id: "test", publicKey: { challenge: "_w" } },
    { access_token: "token", refresh_token: "temporary" },
  );
  await createDeviceAccess("https://example.test", fetch).loginWithPasskey();
  expect(get.mock.calls[0][0].publicKey.challenge).toEqual(new Uint8Array([255]));
  expect(JSON.parse(String(fetch.mock.calls[1][1]?.body)).credential.response).toMatchObject({
    signature: "_w",
    userHandle: null,
  });
});

it("treats unknown local values and inaccessible storage as a refusal to resume", () => {
  install("window", { isSecureContext: false });
  expect(supportsPasskeys()).toBe(false);
  const data = new Map<string, string>();
  install("localStorage", {
    getItem: (key: string) => data.get(key),
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
  expect(writeDevicePreference("passkey")).toBe(true);
  expect([...data.values()]).toEqual(["passkey"]);
  data.set("cori:device-option", "unexpected");
  expect(readDevicePreference()).toBeNull();
  install("localStorage", undefined);
  expect(writeDevicePreference("automatic")).toBe(false);
  expect(readDevicePreference()).toBeNull();
});
