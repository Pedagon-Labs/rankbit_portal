const base = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
export const usingApi = Boolean(base) && import.meta.env.MODE !== "mock";
let clockOffset = 0;
export const apiNow = () => Date.now() + clockOffset;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  options?: Pick<RequestInit, "priority" | "signal">,
): Promise<T> {
  const started = Date.now();
  const timeout = AbortSignal.timeout(15000);
  const res = await fetch(base + path, {
    method,
    credentials: "include",
    priority: options?.priority,
    signal: options?.signal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([options.signal, timeout])
      : timeout,
    ...(body !== undefined
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const clock = res.headers.get("X-Rankbit-Time");
  if (clock && Number.isFinite(Number(clock)))
    clockOffset = Number(clock) - (started + Date.now()) / 2;
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    throw new ApiError(
      res.status,
      payload?.error ?? "Unable to connect to Rankbit.",
    );
  }
  return res.json() as Promise<T>;
}
export function apiImage(name: string) {
  return (usingApi ? base + "/assets/images/" : "/__rankbit/images/") + name;
}
