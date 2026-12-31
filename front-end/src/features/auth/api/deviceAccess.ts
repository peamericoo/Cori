import { getApiBaseUrl } from "../../../shared/config/env";
import { mapTokens, requestJson } from "./authApiClient";
import { registerCredential, requestCredential } from "./passkeys";
import type { AuthTokens, TokenPairResponse, LogoutResponse } from "./types";

export type PasskeyRecord = { id: string; created_at: string; last_used_at: string | null };
type Options<T> = { challenge_id: string; publicKey: T };
type CookieResponse = Omit<TokenPairResponse, "refresh_token">;

export function createDeviceAccess(baseUrl = getApiBaseUrl(), fetchImpl = fetch) {
  const endpoint = baseUrl.replace(/\/$/, "") + "/auth";
  const bearer = (token: string) => ({ Authorization: "Bearer " + token });
  async function post<T>(
    path: string,
    body: object,
    token?: string,
    cookie = false,
    signal?: AbortSignal,
  ) {
    const firstParty = cookie && process.env.EXPO_PUBLIC_SESSION_PROXY === "1";
    return requestJson<T>(fetchImpl, firstParty ? "/auth" : endpoint, path, {
      ...(firstParty ? { referrerPolicy: "same-origin" as const } : {}),
      method: "POST",
      body: JSON.stringify(body),
      headers: token ? bearer(token) : {},
      credentials: cookie ? "include" : "omit",
      signal,
    });
  }
  async function exchange(path: string, body: object = {}, token?: string): Promise<AuthTokens> {
    const result = await post<CookieResponse>(
      path,
      body,
      token,
      true,
      AbortSignal.timeout?.(12000),
    );
    if (!result.access_token) throw new Error("Sessão indisponível.");
    return {
      accessToken: result.access_token,
      refreshToken: null,
      accessExpiresIn: result.access_expires_in,
      refreshExpiresIn: result.refresh_expires_in,
    };
  }

  return {
    async loginWithPasskey(signal?: AbortSignal) {
      const options = await post<Options<PublicKeyCredentialRequestOptionsJSON>>(
        "/passkeys/login/options",
        {},
        undefined,
        false,
        signal,
      );
      const credential = await requestCredential(options.publicKey, signal);
      const result = await post<TokenPairResponse>(
        "/passkeys/login/verify",
        {
          challenge_id: options.challenge_id,
          credential,
        },
        undefined,
        false,
        signal,
      );
      return mapTokens(result);
    },
    async registerPasskey(token: string, signal?: AbortSignal) {
      const options = await post<Options<PublicKeyCredentialCreationOptionsJSON>>(
        "/passkeys/register/options",
        {},
        token,
        false,
        signal,
      );
      const credential = await registerCredential(options.publicKey, signal);
      return post<PasskeyRecord>(
        "/passkeys/register/verify",
        {
          challenge_id: options.challenge_id,
          credential,
        },
        token,
        false,
        signal,
      );
    },
    listPasskeys(token: string) {
      return requestJson<PasskeyRecord[]>(fetchImpl, endpoint, "/passkeys", {
        method: "GET",
        headers: bearer(token),
      });
    },
    removePasskey(token: string, id: string) {
      return requestJson<{ success: boolean; current_revoked: boolean }>(
        fetchImpl,
        endpoint,
        "/passkeys/" + encodeURIComponent(id),
        {
          method: "DELETE",
          headers: bearer(token),
        },
      );
    },
    remember(token: string, refresh: string) {
      return exchange("/remember", { refresh_token: refresh }, token);
    },
    resume() {
      return exchange("/resume");
    },
    forget() {
      return post<LogoutResponse>("/forget", {}, undefined, true, AbortSignal.timeout?.(10000));
    },
  };
}

export type DeviceAccessClient = ReturnType<typeof createDeviceAccess>;
