/** Error raised when the KROS API answers with a non-2xx status or an unreadable body. */
export class KrosApiError extends Error {
  readonly status: number;
  readonly method: string;
  readonly path: string;
  /** Parsed response body (JSON object) or raw text, if any. */
  readonly body: unknown;

  constructor(message: string, init: { status: number; method: string; path: string; body?: unknown }) {
    super(message);
    this.name = "KrosApiError";
    this.status = init.status;
    this.method = init.method;
    this.path = init.path;
    this.body = init.body;
  }
}

/** Error raised when credentials are missing or a safety gate refuses a call. */
export class KrosConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KrosConfigError";
  }
}

const STATUS_HINTS: Record<number, string> = {
  401: "Unauthorized: the API token is missing or invalid. Create a manual token in KROS Nastavenia → API prepojenia.",
  402: "Payment Required: the company API licence is missing or expired.",
  403: "Forbidden: this operation is not allowed for the company.",
  404: "Not Found: the requested document or resource does not exist.",
  409: "Conflict: an identical POST was already accepted within 120 seconds, the invoice is already sending, or the document can no longer be edited.",
  422: "Unprocessable Content: the expense failed validation.",
  429: "Too Many Requests: KROS rate limit exceeded (10 req/s, 300 req/min; movements, delivery notes and attachments 3 req/s).",
};

/** Human-readable hint for well-known KROS HTTP statuses. */
export function statusHint(status: number): string | undefined {
  return STATUS_HINTS[status];
}

/** Extracts a human-readable message from KROS error bodies. */
export function extractApiMessage(body: unknown): string | undefined {
  if (typeof body === "string") return body.trim() || undefined;
  if (!body || typeof body !== "object") return undefined;
  const b = body as Record<string, unknown>;
  for (const key of ["message", "detail", "title", "error", "errorCode"]) {
    const v = b[key];
    if (typeof v === "string" && v.trim()) return v;
  }
  if (Array.isArray(b.errors)) {
    try {
      return JSON.stringify(b.errors);
    } catch {
      return undefined;
    }
  }
  if (b.errors && typeof b.errors === "object") {
    try {
      return JSON.stringify(b.errors);
    } catch {
      return undefined;
    }
  }
  if (Array.isArray(b.problems)) {
    try {
      return JSON.stringify(b.problems);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function formatApiError(status: number, method: string, path: string, body: unknown): string {
  const hint = statusHint(status);
  const detail = extractApiMessage(body);
  const parts = [`KROS API ${method} ${path} failed with HTTP ${status}`];
  if (hint) parts.push(hint);
  if (detail && detail !== hint) parts.push(detail);
  return parts.join(": ");
}
