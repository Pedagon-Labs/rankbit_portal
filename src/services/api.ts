const base = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
export const usingApi = Boolean(base) && import.meta.env.MODE !== "mock";
let clockOffset = 0;
export const apiNow = () => Date.now() + clockOffset;
type ApiSession = { getToken: () => Promise<string | null>; signOut: () => Promise<void> };
let session: ApiSession | undefined;

export function setApiSession(value?: ApiSession) {
  session = value;
}

export function signOutApiSession() {
  return session?.signOut() ?? Promise.resolve();
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  options?: Pick<RequestInit, "priority" | "signal" | "keepalive">,
): Promise<T> {
  const identity = session;
  const ensureIdentity = () => {
    if (identity !== session)
      throw new DOMException("The active session changed.", "AbortError");
  };
  const token = await identity?.getToken();
  ensureIdentity();
  if (!token) throw new ApiError(401, "Sign in to continue.");
  const started = Date.now();
  const timeout = AbortSignal.timeout(15000);
  const res = await fetch(base + path, {
    method,
    credentials: "omit",
    headers: {
      Authorization: "Bearer " + token,
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    priority: options?.priority,
    keepalive: options?.keepalive,
    signal: options?.signal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([options.signal, timeout])
      : timeout,
    ...(body !== undefined
      ? {
          body: JSON.stringify(body),
        }
      : {}),
  });
  ensureIdentity();
  const clock = res.headers.get("X-Rankbit-Time");
  if (clock && Number.isFinite(Number(clock)))
    clockOffset = Number(clock) - (started + Date.now()) / 2;
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    ensureIdentity();
    throw new ApiError(
      res.status,
      payload?.error ?? "Unable to connect to Rankbit.",
      payload?.code,
    );
  }
  const payload = await res.json() as T;
  ensureIdentity();
  return payload;
}
export function apiImage(name: string) {
  return (usingApi ? base + "/assets/images/" : "/__rankbit/images/") + name;
}
