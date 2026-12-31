import type { AuthApiClient } from "../src/features/auth/api/authApiClient";
import type { AuthProfile, AuthTokens } from "../src/features/auth/api/types";
import { createAuthStore } from "../src/features/auth/store/createAuthStore";
import type {
  AuthSessionStorage,
  PersistedAuthSession,
} from "../src/features/auth/storage/authSessionStorage";

function makeTokens(): AuthTokens {
  return {
    accessToken: "access-token",
    refreshToken: "refresh-token",
    accessExpiresIn: 1800,
    refreshExpiresIn: 86400,
  };
}

function makeProfile(): AuthProfile {
  return {
    userId: "user-1",
    tenantId: "tenant-1",
    psychologistId: "psy-1",
    email: "dr@cori.dev",
    fullName: "Dra. Cori",
    onboardingCompleted: false,
  };
}

function createDependencies() {
  const apiClient: jest.Mocked<AuthApiClient> = {
    login: jest.fn(),
    refresh: jest.fn(),
    logout: jest.fn(),
    me: jest.fn(),
    identity: jest.fn().mockResolvedValue({ role: "professional", user_id: "user-1" }),
  };

  apiClient.logout.mockResolvedValue({ success: true });

  const storage: jest.Mocked<AuthSessionStorage> = {
    load: jest.fn(),
    save: jest.fn(),
    clear: jest.fn(),
  };

  return { apiClient, storage };
}

describe("auth store", () => {
  it("rehydrates session from storage", async () => {
    const { apiClient, storage } = createDependencies();
    const tokens = makeTokens();
    const profile = makeProfile();

    const persisted: PersistedAuthSession = {
      role: "psychologist",
      tokens,
      profile,
    };

    storage.load.mockResolvedValue(persisted);
    apiClient.me.mockResolvedValue(profile);

    const store = createAuthStore({
      apiClient,
      storage,
    });

    await store.actions.hydrate();

    expect(store.getState()).toMatchObject({
      hydrated: true,
      status: "authenticated",
      role: "psychologist",
      tokens,
      profile,
      error: null,
    });
    expect(storage.save).toHaveBeenCalledTimes(1);
  });

  it("logs in psychologist and persists tokens", async () => {
    const { apiClient, storage } = createDependencies();
    const tokens = makeTokens();
    const profile = makeProfile();

    apiClient.login.mockResolvedValue(tokens);
    apiClient.me.mockResolvedValue(profile);

    const store = createAuthStore({
      apiClient,
      storage,
    });

    await store.actions.loginPsychologist({
      email: "dr@cori.dev",
      password: "dev123456",
    });

    expect(apiClient.login).toHaveBeenCalledWith({
      email: "dr@cori.dev",
      password: "dev123456",
    });
    expect(store.getState().status).toBe("authenticated");
    expect(store.getState().tokens).toEqual(tokens);
    expect(storage.save).toHaveBeenCalledTimes(1);
  });

  it("clears state and storage on logout", async () => {
    const { apiClient, storage } = createDependencies();
    const tokens = makeTokens();
    const profile = makeProfile();

    apiClient.login.mockResolvedValue(tokens);
    apiClient.me.mockResolvedValue(profile);
    apiClient.logout.mockResolvedValue({ success: true });

    const store = createAuthStore({
      apiClient,
      storage,
    });

    await store.actions.loginPsychologist({
      email: "dr@cori.dev",
      password: "dev123456",
    });
    await store.actions.logout();

    expect(apiClient.logout).toHaveBeenCalledWith({ refresh_token: "refresh-token" });
    expect(storage.clear).toHaveBeenCalled();
    expect(store.getState().status).toBe("anonymous");
    expect(store.getState().tokens).toBeNull();
  });

  it("keeps anonymous state when login fails", async () => {
    const { apiClient, storage } = createDependencies();
    apiClient.login.mockRejectedValue(new Error("Credenciais invalidas."));

    const store = createAuthStore({
      apiClient,
      storage,
    });

    await expect(
      store.actions.loginPsychologist({
        email: "wrong@cori.dev",
        password: "wrongpass",
      }),
    ).rejects.toThrow("Credenciais invalidas.");

    expect(store.getState().status).toBe("anonymous");
    expect(store.getState().tokens).toBeNull();
    expect(store.getState().error).toBe("Credenciais invalidas.");
  });

  it("updates onboarding completion after wizard save", async () => {
    const { apiClient, storage } = createDependencies();
    const tokens = makeTokens();
    const profile = makeProfile();

    apiClient.login.mockResolvedValue(tokens);
    apiClient.me.mockResolvedValue(profile);

    const store = createAuthStore({
      apiClient,
      storage,
    });

    await store.actions.loginPsychologist({
      email: "dr@cori.dev",
      password: "dev123456",
    });
    await store.actions.setOnboardingCompleted(true);

    expect(store.getState().profile?.onboardingCompleted).toBe(true);
    expect(storage.save).toHaveBeenCalledTimes(2);
  });

  it("does not grant a professional session to a profile without a psychologist id", async () => {
    const deps = createDependencies();
    deps.apiClient.login.mockResolvedValue(makeTokens());
    deps.apiClient.me.mockResolvedValue({ ...makeProfile(), psychologistId: null });
    const store = createAuthStore(deps);
    await expect(
      store.actions.loginPsychologist({ email: "p@example.test", password: "invalid" }),
    ).rejects.toThrow();
    expect(store.getState().status).toBe("anonymous");
    expect(deps.storage.save).not.toHaveBeenCalled();
  });
  it("coalesces refresh requests and does not resurrect a terminated session", async () => {
    const deps = createDependencies();
    deps.apiClient.login.mockResolvedValue(makeTokens());
    deps.apiClient.me.mockResolvedValue(makeProfile());
    const store = createAuthStore(deps);
    await store.actions.loginPsychologist({ email: "p@example.test", password: "invalid" });
    let resolve!: (tokens: AuthTokens) => void;
    deps.apiClient.refresh.mockReturnValue(
      new Promise<AuthTokens>((r) => {
        resolve = r;
      }),
    );
    const first = store.actions.refreshSession();
    const second = store.actions.refreshSession();
    await store.actions.logout();
    resolve(makeTokens());
    await Promise.allSettled([first, second]);
    expect(deps.apiClient.refresh).toHaveBeenCalledTimes(1);
    expect(store.getState().status).toBe("anonymous");
    expect(deps.storage.save).toHaveBeenCalledTimes(1);
  });
});

describe("mobile identity boundary", () => {
  it("keeps a patient out of professional profile and onboarding at login and renewal", async () => {
    const deps = createDependencies();
    deps.apiClient.login.mockResolvedValue(makeTokens());
    deps.apiClient.identity.mockResolvedValue({ role: "patient", user_id: "user-2" });
    deps.apiClient.refresh.mockResolvedValue(makeTokens());
    const store = createAuthStore(deps);
    await store.actions.login({ email: "p@example.test", password: "unused" });
    await store.actions.setOnboardingCompleted(true);
    await store.actions.refreshSession();
    expect(store.getState()).toMatchObject({
      status: "authenticated",
      role: "patient",
      userId: "user-2",
      profile: null,
    });
    expect(deps.apiClient.me).not.toHaveBeenCalled();
    expect(deps.apiClient.identity).toHaveBeenCalledTimes(2);
    await store.actions.logout();
    expect(store.getState()).toMatchObject({
      status: "anonymous",
      role: null,
      userId: null,
      profile: null,
      tokens: null,
    });
  });
  it("does not downgrade failed professional identity checks to patient sessions", async () => {
    const deps = createDependencies();
    deps.apiClient.login.mockResolvedValue(makeTokens());
    deps.apiClient.me.mockResolvedValue({ ...makeProfile(), userId: "user-2" });
    const store = createAuthStore(deps);
    await expect(
      store.actions.login({ email: "p@example.test", password: "unused" }),
    ).rejects.toThrow();
    expect(store.getState().status).toBe("anonymous");
    expect(deps.apiClient.logout).toHaveBeenCalled();
    expect(deps.storage.save).not.toHaveBeenCalled();
  });
  it("rejects any role or user change during refresh", async () => {
    const deps = createDependencies();
    deps.apiClient.login.mockResolvedValue(makeTokens());
    deps.apiClient.me.mockResolvedValue(makeProfile());
    deps.apiClient.refresh.mockResolvedValue(makeTokens());
    const store = createAuthStore(deps);
    await store.actions.login({ email: "p@example.test", password: "unused" });
    deps.apiClient.identity.mockResolvedValue({ role: "patient", user_id: "user-1" });
    await expect(store.actions.refreshSession()).rejects.toThrow();
    expect(store.getState().status).toBe("anonymous");
    expect(deps.storage.clear).toHaveBeenCalled();
  });
});

it("ignores retirement of a rotating token and closes a genuinely revoked access", async () => {
  const deps = createDependencies();
  const tokens = makeTokens();
  const rotated = { ...tokens, accessToken: "next-access", refreshToken: "next-refresh" };
  deps.apiClient.login.mockResolvedValue(tokens);
  deps.apiClient.refresh.mockResolvedValue(rotated);
  deps.apiClient.me.mockResolvedValue(makeProfile());
  const store = createAuthStore(deps);
  await store.actions.login({ email: "p@example.test", password: "unused" });
  const flight = store.actions.refreshSession();
  store.actions.invalidate(tokens.accessToken);
  await flight;
  store.actions.invalidate(tokens.accessToken);
  expect(store.getState().tokens).toEqual(rotated);
  store.actions.invalidate(rotated.accessToken);
  expect(store.getState().status).toBe("anonymous");
  expect(store.getState().tokens).toBeNull();
});

it("warns after local logout without a server confirmation and clears the warning on login", async () => {
  const deps = createDependencies();
  deps.apiClient.login.mockResolvedValue(makeTokens());
  deps.apiClient.me.mockResolvedValue(makeProfile());
  deps.apiClient.logout.mockRejectedValueOnce(new TypeError("Offline"));
  const store = createAuthStore(deps);
  const login = { email: "p@example.test", password: "unused" };
  await store.actions.login(login);
  await store.actions.logout();
  expect(store.getState()).toMatchObject({
    status: "anonymous",
    logoutUnconfirmed: true,
    userId: null,
    tokens: null,
    profile: null,
  });
  expect(deps.storage.clear).toHaveBeenCalled();
  await store.actions.login(login);
  expect(store.getState().logoutUnconfirmed).toBe(false);
  await store.actions.logout();
  expect(store.getState().logoutUnconfirmed).toBe(false);
});

it("does not show a stale logout failure to another signed-in user", async () => {
  const deps = createDependencies();
  deps.apiClient.login.mockResolvedValue(makeTokens());
  deps.apiClient.me.mockResolvedValue(makeProfile());
  let finish!: (value: { success: boolean }) => void;
  deps.apiClient.logout.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const store = createAuthStore(deps);
  const login = { email: "p@example.test", password: "unused" };
  await store.actions.login(login);
  const exiting = store.actions.logout();
  await Promise.resolve();
  deps.apiClient.identity.mockResolvedValue({ role: "patient", user_id: "user-2" });
  await store.actions.login(login);
  finish({ success: false });
  await exiting;
  expect(store.getState()).toMatchObject({
    userId: "user-2",
    logoutUnconfirmed: false,
    role: "patient",
  });
});
