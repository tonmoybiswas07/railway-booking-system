export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000/api/v1";

export type ApiError = {
  code?: string;
  message?: string;
  details?: unknown;
};

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = (json as { error?: ApiError })?.error;
    const message = error?.message || "Request failed";
    const err = new Error(message) as Error & { status?: number; code?: string; details?: unknown };
    err.status = res.status;
    err.code = error?.code;
    err.details = error?.details;
    throw err;
  }
  return json as T;
}
