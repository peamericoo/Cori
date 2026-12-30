import AsyncStorage from "@react-native-async-storage/async-storage";

import type { AuthProfile, AuthTokens } from "../api/types";

const STORAGE_KEY = "@cori:v2:auth-session";

export type AuthRole = "psychologist" | "patient";

export interface PersistedAuthSession {
  role: AuthRole;
  tokens: AuthTokens;
  profile: AuthProfile | null;
  userId?: string;
}

export interface AuthSessionStorage {
  load: () => Promise<PersistedAuthSession | null>;
  save: (session: PersistedAuthSession) => Promise<void>;
  clear: () => Promise<void>;
}

// Tokens, clinical drafts and retry queues must not survive closing the browser.
let currentSession: PersistedAuthSession | null = null;
const drafts = new Map<string, string>();
export const sessionDrafts = {
  async getItem(key: string) {
    return drafts.get(key) ?? null;
  },
  async setItem(key: string, value: string) {
    drafts.set(key, value);
  },
};
export const authSessionStorage: AuthSessionStorage = {
  async load() {
    // Retire the old session. Never load or discard drafts whose owner is unknown.
    await AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
    return currentSession;
  },
  async save(session) {
    if (!session.userId || session.userId !== currentSession?.userId) drafts.clear();
    currentSession = session;
  },
  async clear() {
    currentSession = null;
    drafts.clear();
  },
};
