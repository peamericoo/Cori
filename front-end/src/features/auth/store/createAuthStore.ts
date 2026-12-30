import { createStore } from "../../../shared/store/createStore";
import type { AuthApiClient } from "../api/authApiClient";
import { AuthApiError } from "../api/authApiClient";
import type { AuthProfile, AuthTokens, LoginRequest } from "../api/types";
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
}

export interface AuthStoreDependencies {
  apiClient: AuthApiClient;
  storage: AuthSessionStorage;
}

export interface AuthStoreActions {
  hydrate: () => Promise<void>;
  login: (payload: LoginRequest) => Promise<void>;
  loginPsychologist: (payload: LoginRequest) => Promise<void>;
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
};

function toUserMessage(error: unknown): string {
  if (error instanceof AuthApiError) {
    return error.message;
  }

  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return "Nao foi possivel concluir a autenticacao.";
}

export function createAuthStore(dependencies: AuthStoreDependencies): AuthStore {
  const baseStore = createStore<AuthState>(initialAuthState);

  const setAnonymousState = (error: string | null): void => {
    baseStore.setState((previous) => ({
      ...previous,
      hydrated: true,
      loading: false,
      status: "anonymous",
      role: null,
      userId: null,
      tokens: null,
      profile: null,
      error,
    }));
  };

  type Session = PersistedAuthSession & { userId: string };
  async function resolveIdentity(tokens: AuthTokens): Promise<Session> {
    const identity = await dependencies.apiClient.identity(tokens.accessToken);
    const userId = identity.user_id;
    if (identity.role === "patient") return { role: "patient", tokens, userId, profile: null };
    if (identity.role !== "professional") throw new Error("Perfil indisponível.");
    const profile = await dependencies.apiClient.me(tokens.accessToken);
    if (!profile.psychologistId || profile.userId !== userId) throw new Error("Acesso restrito.");
    return { role: "psychologist", tokens, profile, userId };
  }

  const setAuthenticatedState = ({ role, tokens, profile, userId }: Session): void => {
    baseStore.setState((previous) => ({
      ...previous,
      hydrated: true,
      loading: false,
      status: "authenticated",
      logoutUnconfirmed: false,
      role,
      userId,
      tokens,
      profile,
      error: null,
    }));
  };

  let generation = 0;
  let refreshInFlight: Promise<void> | null = null;

  async function renew(): Promise<void> {
    const { tokens: previous, userId, role } = baseStore.getState();
    if (!previous || !userId || !role) throw new Error("Sessão indisponível.");
    const started = generation;
    let tokens: AuthTokens | undefined;
    try {
      tokens = await dependencies.apiClient.refresh({ refresh_token: previous.refreshToken });
      if (generation !== started) {
        await dependencies.apiClient.logout({ refresh_token: tokens.refreshToken });
        return;
      }
      const session = await resolveIdentity(tokens);
      if (generation !== started || session.userId !== userId || session.role !== role) {
        throw new Error("Sessão alterada.");
      }
      await dependencies.storage.save(session);
      if (generation === started) setAuthenticatedState(session);
    } catch (error) {
      if (generation === started) {
        setAnonymousState(toUserMessage(error));
        await dependencies.storage.clear();
      }
      if (tokens) {
        await dependencies.apiClient
          .logout({ refresh_token: tokens.refreshToken })
          .catch(() => undefined);
      }
      throw error;
    }
  }

  async function login(payload: LoginRequest, professionalOnly: boolean) {
    const started = ++generation;
    baseStore.setState((previous) => ({ ...previous, loading: true, error: null }));
    let tokens: AuthTokens | undefined;
    try {
      tokens = await dependencies.apiClient.login(payload);
      const session = await resolveIdentity(tokens);
      if (started !== generation || (professionalOnly && session.role !== "psychologist")) {
        throw new Error("Acesso restrito ao profissional.");
      }
      await dependencies.storage.save(session);
      if (started === generation) setAuthenticatedState(session);
    } catch (error) {
      if (tokens) {
        await dependencies.apiClient
          .logout({ refresh_token: tokens.refreshToken })
          .catch(() => undefined);
      }
      if (started === generation) setAnonymousState(toUserMessage(error));
      throw error;
    }
  }

  const actions: AuthStoreActions = {
    async hydrate(): Promise<void> {
      const currentState = baseStore.getState();
      if (currentState.hydrated || currentState.loading) {
        return;
      }

      baseStore.setState((previous) => ({
        ...previous,
        loading: true,
        error: null,
      }));

      try {
        const persisted = await dependencies.storage.load();
        if (persisted === null) {
          setAnonymousState(null);
          return;
        }

        const session = await resolveIdentity(persisted.tokens);
        const userId = persisted.userId ?? persisted.profile?.userId;
        if (persisted.role !== session.role || userId !== session.userId)
          throw new Error("Acesso restrito.");
        setAuthenticatedState(session);
        await dependencies.storage.save(session);
      } catch {
        await dependencies.storage.clear();
        setAnonymousState(null);
      }
    },

    login: (payload) => login(payload, false),
    loginPsychologist: (payload) => login(payload, true),

    refreshSession() {
      if (!refreshInFlight) {
        const flight = renew().finally(() => {
          if (refreshInFlight === flight) refreshInFlight = null;
        });
        refreshInFlight = flight;
      }
      return refreshInFlight;
    },

    invalidate(accessToken) {
      // Rotation retires the old token on the server before the fresh pair arrives here.
      // A late HTTP 401 or socket close from the previous session must not log out its successor.
      if (refreshInFlight || baseStore.getState().tokens?.accessToken !== accessToken) return;
      void actions.logout();
    },

    async logout() {
      const { tokens } = baseStore.getState();
      const started = ++generation;
      refreshInFlight = null;
      setAnonymousState(null);
      await dependencies.storage.clear();
      if (!tokens) return;

      let confirmed = false;
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        try {
          const result = await dependencies.apiClient.logout({
            refresh_token: tokens.refreshToken,
          });
          confirmed = result.success;
        } catch {
          // Never retain a refresh token to retry after reconnecting.
        }
      }
      if (generation === started && !confirmed) {
        baseStore.setState((previous) => ({ ...previous, logoutUnconfirmed: true }));
      }
    },

    async setOnboardingCompleted(onboardingCompleted: boolean): Promise<void> {
      const currentState = baseStore.getState();
      if (
        currentState.status !== "authenticated" ||
        currentState.tokens === null ||
        currentState.profile === null ||
        currentState.role !== "psychologist" ||
        currentState.userId === null
      ) {
        return;
      }

      const profile = {
        ...currentState.profile,
        onboardingCompleted,
      };

      const session = {
        role: currentState.role,
        tokens: currentState.tokens,
        userId: currentState.userId,
        profile,
      };
      await dependencies.storage.save(session);
      if (currentState.tokens === baseStore.getState().tokens) setAuthenticatedState(session);
    },

    clearError(): void {
      baseStore.setState((previous) => ({
        ...previous,
        error: null,
      }));
    },
  };

  return {
    getState: baseStore.getState,
    subscribe: baseStore.subscribe,
    actions,
  };
}
