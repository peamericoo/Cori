import { createStore } from "../../../shared/store/createStore";
import { AuthApiError, type AuthApiClient } from "../api/authApiClient";
import type { AuthProfile, AuthTokens, LoginRequest } from "../api/types";
import type { DeviceAccessClient } from "../api/deviceAccess";
import { passkeyMessage } from "../api/passkeys";
import type { DevicePreference } from "../storage/devicePreference";
import type {
  AuthRole,
  AuthSessionStorage,
  PersistedAuthSession,
} from "../storage/authSessionStorage";

export type AuthStatus = "anonymous" | "authenticated";
export interface AuthState {
  hydrated: boolean;
  logoutUnconfirmed: boolean;
  loading: boolean;
  status: AuthStatus;
  role: AuthRole | null;
  userId: string | null;
  tokens: AuthTokens | null;
  profile: AuthProfile | null;
  error: string | null;
  chooseSignIn: boolean;
}

export interface AuthStoreDependencies {
  apiClient: AuthApiClient;
  storage: AuthSessionStorage;
  device?: {
    api: DeviceAccessClient;
    read: () => DevicePreference;
    write: (value: DevicePreference) => boolean;
    listen: (update: () => void) => () => void;
    lock: <T>(task: () => Promise<T>) => Promise<T>;
  };
}

export interface AuthStoreActions {
  hydrate: () => Promise<void>;
  watchDevice: () => () => void;
  login: (payload: LoginRequest) => Promise<void>;
  loginPsychologist: (payload: LoginRequest) => Promise<void>;
  loginWithPasskey: () => Promise<void>;
  registerPasskey: () => Promise<void>;
  skipChoice: () => void;
  enableAutomatic: () => Promise<void>;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  invalidate: (accessToken: string) => void;
  setOnboardingCompleted: (onboardingCompleted: boolean) => Promise<void>;
  clearError: () => void;
}

export interface AuthStore {
  getState: () => AuthState;
  subscribe: (listener: () => void) => () => void;
  actions: AuthStoreActions;
}

const initialAuthState: AuthState = {
  hydrated: false,
  logoutUnconfirmed: false,
  loading: false,
  status: "anonymous",
  role: null,
  userId: null,
  tokens: null,
  profile: null,
  error: null,
  chooseSignIn: false,
};

function toUserMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Não foi possível concluir a autenticação.";
}
function online() {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

export function createAuthStore({ apiClient, storage, device }: AuthStoreDependencies): AuthStore {
  const baseStore = createStore<AuthState>(initialAuthState);
  let generation = 0;
  let refreshInFlight: Promise<void> | null = null;
  let ceremony: AbortController | null = null;

  function setAnonymousState(error: string | null, logoutUnconfirmed = false) {
    baseStore.setState({ ...initialAuthState, hydrated: true, error, logoutUnconfirmed });
  }

  type Session = PersistedAuthSession & { userId: string };
  async function resolveIdentity(tokens: AuthTokens): Promise<Session> {
    const identity = await apiClient.identity(tokens.accessToken);
    const userId = identity.user_id;
    if (identity.role === "patient") return { role: "patient", tokens, userId, profile: null };
    if (identity.role !== "professional") throw new Error("Perfil indisponível.");
    const profile = await apiClient.me(tokens.accessToken);
    if (!profile.psychologistId || profile.userId !== userId) throw new Error("Acesso restrito.");
    return { role: "psychologist", tokens, profile, userId };
  }

  function setAuthenticatedState(session: Session, chooseSignIn = false) {
    baseStore.setState({
      ...initialAuthState,
      hydrated: true,
      status: "authenticated",
      ...session,
      chooseSignIn,
    });
  }

  async function retire(tokens: AuthTokens) {
    if (!tokens.refreshToken) return false;
    try {
      return (await apiClient.logout({ refresh_token: tokens.refreshToken })).success;
    } catch {
      return false;
    }
  }

  // A pending logout is never a resume instruction, even on an offline
  // reload. Only a successful server response can clear the pending marker.
  async function forget(force = false) {
    if (!device || !online()) return false;
    try {
      return await device.lock(async () => {
        if (!force && device.read() !== "forget") return true;
        const result = await device.api.forget();
        if (result.success && device.read() === "forget") device.write(null);
        return result.success;
      });
    } catch {
      return false;
    }
  }
  async function resume() {
    if (!device || !online()) throw new Error("Sem conexão.");
    return device.lock(async () => {
      if (device.read() !== "automatic") throw new Error("Entrada automática desativada.");
      try {
        const tokens = await device.api.resume();
        if (device.read() !== "automatic") throw new Error("Entrada automática desativada.");
        return tokens;
      } catch (error) {
        if (
          device.read() === "automatic" &&
          error instanceof AuthApiError &&
          [401, 403].includes(error.statusCode)
        ) {
          device.write(null);
        }
        throw error;
      }
    });
  }

  async function renew(remember: boolean): Promise<void> {
    const { tokens: previous, userId, role, chooseSignIn } = baseStore.getState();
    if (!previous || !userId || !role) throw new Error("Sessão indisponível.");
    const started = generation;
    let tokens: AuthTokens | undefined;
    try {
      if (remember) {
        const refresh = previous.refreshToken;
        if (
          !device ||
          !refresh ||
          !online() ||
          (typeof navigator !== "undefined" && navigator.cookieEnabled === false)
        )
          throw new Error("Entrada automática indisponível.");
        tokens = await device.lock(async () => {
          if (generation !== started || !device.write("forget")) {
            throw new Error("O navegador não permite lembrar sua escolha.");
          }
          const next = await device.api.remember(previous.accessToken, refresh);
          if (generation !== started || !device.write("automatic")) {
            await device.api.forget().catch(() => undefined);
            throw new Error("Entrada automática desativada.");
          }
          return next;
        });
      } else {
        tokens = previous.refreshToken
          ? await apiClient.refresh({ refresh_token: previous.refreshToken })
          : await resume();
      }
      if (generation !== started) {
        await retire(tokens);
        return;
      }
      const session = await resolveIdentity(tokens);
      if (
        generation !== started ||
        session.userId !== userId ||
        session.role !== role ||
        (!tokens.refreshToken && device?.read() !== "automatic")
      ) {
        throw new Error("Sessão alterada.");
      }
      await storage.save(session);
      if (generation === started) setAuthenticatedState(session, !remember && chooseSignIn);
    } catch (error) {
      if (generation === started) {
        // Before the exchange, the password session can still be used.
        if (remember && !tokens) {
          if (device?.read() === "forget") void forget();
        } else {
          if (device && remember) {
            device.write("forget");
            void forget();
          }
          setAnonymousState(toUserMessage(error));
          await storage.clear();
        }
      }
      if (tokens) await retire(tokens);
      throw error;
    }
  }

  function rotate(remember: boolean): Promise<void> {
    if (refreshInFlight) {
      if (remember) return refreshInFlight.then(() => rotate(true));
      return refreshInFlight;
    }
    const flight = renew(remember).finally(() => {
      if (refreshInFlight === flight) refreshInFlight = null;
    });
    refreshInFlight = flight;
    return flight;
  }

  async function login(payload: LoginRequest | null, professionalOnly: boolean) {
    if (baseStore.getState().loading) return;
    const started = ++generation;
    baseStore.setState((previous) => ({ ...previous, loading: true, error: null }));
    let tokens: AuthTokens | undefined;
    try {
      if (payload) {
        tokens = await apiClient.login(payload);
      } else {
        if (!device) throw new Error("Chave de acesso indisponível.");
        ceremony = new AbortController();
        tokens = await device.api.loginWithPasskey(ceremony.signal);
      }
      const session = await resolveIdentity(tokens);
      if (started !== generation || (professionalOnly && session.role !== "psychologist")) {
        throw new Error("Acesso restrito ao profissional.");
      }
      if (device?.read() === "automatic") device.write("forget");
      if (device?.read() === "forget") void forget();
      await storage.save(session);
      if (started === generation) {
        if (device && !payload && device.read() !== "forget") device.write("passkey");
        setAuthenticatedState(session, !!payload && !!device && device.read() !== "passkey");
      }
    } catch (error) {
      if (tokens) await retire(tokens);
      if (started === generation)
        setAnonymousState(payload ? toUserMessage(error) : passkeyMessage(error));
      throw error;
    } finally {
      if (started === generation) ceremony = null;
    }
  }

  const actions: AuthStoreActions = {
    watchDevice() {
      if (!device) return () => {};
      return device.listen(() => {
        const pref = device.read();
        const current = baseStore.getState();
        // Logout in another tab also removes this tab's in-memory identity.
        if (current.tokens?.refreshToken === null && pref !== "automatic") {
          generation++;
          refreshInFlight = null;
          ceremony?.abort();
          setAnonymousState(null, pref === "forget");
          void storage.clear();
        }
        if (pref === "forget")
          void forget().then((ok) => {
            if (ok) baseStore.setState((s) => ({ ...s, logoutUnconfirmed: false }));
          });
      });
    },
    async hydrate() {
      const current = baseStore.getState();
      if (current.hydrated || current.loading) return;
      const started = generation;
      baseStore.setState({ ...current, loading: true, error: null });
      try {
        const persisted = await storage.load();
        if (generation !== started) return;
        const option = device?.read();
        if (option === "forget") {
          setAnonymousState(null, true);
          void forget().then((ok) => {
            if (ok && generation === started) setAnonymousState(null);
          });
          return;
        }
        if (!persisted && option !== "automatic") {
          setAnonymousState(null);
          return;
        }
        const tokens = persisted?.tokens ?? (await resume());
        const session = await resolveIdentity(tokens);
        if (generation !== started) return;
        if (
          (persisted &&
            (persisted.role !== session.role ||
              (persisted.userId ?? persisted.profile?.userId) !== session.userId)) ||
          (!tokens.refreshToken && device?.read() !== "automatic")
        )
          throw new Error("Acesso restrito.");
        await storage.save(session);
        if (generation === started) setAuthenticatedState(session);
      } catch {
        if (generation !== started) return;
        await storage.clear();
        if (generation === started) setAnonymousState(null);
      }
    },
    login: (payload) => login(payload, false),
    loginPsychologist: (payload) => login(payload, true),
    loginWithPasskey: () => login(null, false),
    async registerPasskey() {
      const tokens = baseStore.getState().tokens;
      if (!device || !tokens || ceremony) throw new Error("Sessão indisponível.");
      const controller = new AbortController();
      ceremony = controller;
      try {
        await device.api.registerPasskey(tokens.accessToken, controller.signal);
        if (baseStore.getState().tokens !== tokens) return;
        if (tokens.refreshToken && device.read() !== "forget") device.write("passkey");
        actions.skipChoice();
      } finally {
        if (ceremony === controller) ceremony = null;
      }
    },
    skipChoice() {
      baseStore.setState((state) => ({ ...state, chooseSignIn: false }));
    },
    enableAutomatic: () => rotate(true),
    refreshSession: () => rotate(false),
    invalidate(accessToken) {
      // Ignore late 401s and socket closures during intentional token rotation.
      if (refreshInFlight || baseStore.getState().tokens?.accessToken !== accessToken) return;
      // The server already retired this token. A different tab may just
      // have rotated the shared cookie, so only clear this tab's session.
      generation++;
      ceremony?.abort();
      ceremony = null;
      setAnonymousState(null);
      void storage.clear();
    },
    async logout() {
      const { tokens } = baseStore.getState();
      const started = ++generation;
      refreshInFlight = null;
      ceremony?.abort();
      ceremony = null;
      const cookie = tokens?.refreshToken === null || (!tokens && device?.read() === "automatic");
      const pending = cookie && device?.write("forget");
      setAnonymousState(null);
      await storage.clear();
      if (!tokens && !cookie) return;
      const confirmed = cookie
        ? await forget(!pending)
        : !!tokens && online() && (await retire(tokens));
      if (generation === started && !confirmed) {
        baseStore.setState((state) => ({ ...state, logoutUnconfirmed: true }));
      }
    },
    async setOnboardingCompleted(onboardingCompleted: boolean) {
      const current = baseStore.getState();
      if (!current.tokens || !current.profile || current.role !== "psychologist" || !current.userId)
        return;
      const session = {
        role: current.role,
        tokens: current.tokens,
        userId: current.userId,
        profile: { ...current.profile, onboardingCompleted },
      };
      await storage.save(session);
      if (current.tokens === baseStore.getState().tokens)
        setAuthenticatedState(session, current.chooseSignIn);
    },
    clearError() {
      baseStore.setState((state) => ({ ...state, error: null }));
    },
  };
  return { getState: baseStore.getState, subscribe: baseStore.subscribe, actions };
}
