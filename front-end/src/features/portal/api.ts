import { getApiBaseUrl } from "../../shared/config/env";
export async function request<T>(
  token: string,
  path: string,
  method = "GET",
  payload?: unknown,
  idempotency?: string,
): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  try {
    const response = await fetch(getApiBaseUrl() + path, {
      method,
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: path.startsWith("/v1/push/") ? "strict-origin" : "no-referrer",
      signal: abort.signal,
      headers: {
        Authorization: "Bearer " + token,
        ...(payload ? { "Content-Type": "application/json" } : {}),
        ...(idempotency ? { "Idempotency-Key": idempotency } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok)
      throw Object.assign(new Error("Falha na operação"), { statusCode: response.status });
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}
