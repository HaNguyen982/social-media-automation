export class MvpApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); this.name = "MvpApiError"; }
}

export async function mvpApi<T>(path: string, method = "GET", body?: unknown, headers?: Record<string, string>): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.message;
    throw new MvpApiError(Array.isArray(message) ? message.join(" · ") : message || `API trả HTTP ${response.status}`, response.status,
      typeof payload?.code === "string" ? payload.code : undefined);
  }
  return payload as T;
}
