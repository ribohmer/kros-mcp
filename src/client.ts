import { KrosApiError, KrosConfigError, formatApiError } from "./errors.js";

export const DEFAULT_BASE_URL = "https://api-economy.kros.sk";
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** Upper bound on a downloaded PDF, XML or attachment so a huge response cannot exhaust memory. */
export const MAX_BINARY_RESPONSE_BYTES = 25 * 1024 * 1024;

const truthyFlag = (v: string | undefined) =>
  v !== undefined && ["1", "true", "yes", "on"].includes(v.trim().toLowerCase());

export type QueryScalar = string | number | boolean;
export type QueryValue = QueryScalar | QueryScalar[] | undefined | null;
export type Query = Record<string, QueryValue>;

export interface KrosClientOptions {
  /** Defaults to `process.env`. Read lazily, on the first authenticated request. */
  env?: Record<string, string | undefined>;
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  userAgent?: string;
  /** Appended to the missing-credentials error. Defaults to the stdio/env wording. */
  missingCredentialsHint?: string;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT";
  /** Path starting with `/api/`. Path segments must already be encoded. */
  path: string;
  query?: Query;
  body?: unknown;
  /** When true, return raw bytes instead of parsed JSON. */
  binary?: boolean;
  accept?: string;
}

export interface BinaryPayload {
  bytes: Buffer;
  contentType: string;
  filename?: string;
}

const encode = (v: QueryScalar): string => encodeURIComponent(String(v));

export function buildQueryString(query: Query = {}): string {
  const pairs: string[] = [];
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    const k = encodeURIComponent(key);
    if (Array.isArray(value)) {
      for (const item of value) pairs.push(`${k}=${encode(item)}`);
    } else {
      pairs.push(`${k}=${encode(value)}`);
    }
  }
  return pairs.join("&");
}

/** Encodes one path segment and rejects values that could escape the intended path. */
export function pathSegment(value: string | number, name = "value"): string {
  const s = String(value).trim();
  if (!s) throw new KrosConfigError(`Path parameter "${name}" must not be empty.`);
  if (s === "." || s === ".." || /[/?#\\]/.test(s)) {
    throw new KrosConfigError(`Path parameter "${name}" contains invalid characters: ${JSON.stringify(s)}`);
  }
  return encodeURIComponent(s);
}

function refuseLiveFetchInTests(): typeof fetch {
  return (async () => {
    throw new Error("Refusing to call the live KROS API in tests; inject a mocked fetch.");
  }) as typeof fetch;
}

function filenameFromDisposition(header: string | null): string | undefined {
  if (!header) return undefined;
  const utf = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf?.[1]) {
    try {
      return decodeURIComponent(utf[1]);
    } catch {
      return utf[1];
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1];
}

export class KrosClient {
  private readonly env: Record<string, string | undefined>;
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly userAgent: string;
  private readonly missingCredentialsHint: string;

  constructor(options: KrosClientOptions = {}) {
    this.env = options.env ?? process.env;
    this.baseUrl = (options.baseUrl ?? this.env.KROS_API_BASE_URL?.trim() ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    const nodeEnv = this.env.NODE_ENV ?? process.env.NODE_ENV;
    this.fetchImpl = options.fetch ?? (nodeEnv === "test" ? refuseLiveFetchInTests() : globalThis.fetch);
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.userAgent = options.userAgent ?? "kros-mcp/0.1.0";
    this.missingCredentialsHint = options.missingCredentialsHint ?? "Set KROS_API_TOKEN in the MCP server environment.";
  }

  getToken(): string {
    const token = this.env.KROS_API_TOKEN?.trim();
    if (!token) {
      throw new KrosConfigError(`Missing KROS credentials: KROS_API_TOKEN. ${this.missingCredentialsHint}`);
    }
    return token;
  }

  /** True when this client's env/headers enable both writes and destructive actions. */
  allowsDestructive(): boolean {
    return truthyFlag(this.env.KROS_ALLOW_WRITE) && truthyFlag(this.env.KROS_ALLOW_DESTRUCTIVE);
  }

  buildRequest(options: RequestOptions): { url: string; init: RequestInit } {
    const method = options.method ?? "GET";
    if (!options.path.startsWith("/api/")) {
      throw new KrosConfigError(`Unsupported API path (must start with /api/): ${options.path}`);
    }
    const qs = buildQueryString(options.query);
    const url = `${this.baseUrl}${options.path}${qs ? `?${qs}` : ""}`;
    const headers: Record<string, string> = {
      Accept: options.accept ?? (options.binary ? "*/*" : "application/json"),
      Authorization: `Bearer ${this.getToken()}`,
      "User-Agent": this.userAgent,
    };
    const init: RequestInit = { method, headers };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }
    return { url, init };
  }

  private async send(options: RequestOptions): Promise<Response> {
    const method = options.method ?? "GET";
    const { url, init } = this.buildRequest(options);
    try {
      return await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new KrosApiError(`Network error calling ${method} ${options.path}: ${reason}`, {
        status: 0,
        method,
        path: options.path,
      });
    }
  }

  private async parseBody(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  private throwIfFailed(response: Response, method: string, path: string, body: unknown): void {
    if (response.ok) return;
    throw new KrosApiError(formatApiError(response.status, method, path, body), {
      status: response.status,
      method,
      path,
      body,
    });
  }

  /** Sends a request and returns the parsed JSON body (or `null` for empty responses). */
  async request<T = unknown>(options: RequestOptions): Promise<T> {
    const method = options.method ?? "GET";
    const response = await this.send(options);
    const body = await this.parseBody(response);
    this.throwIfFailed(response, method, options.path, body);
    return body as T;
  }

  private throwIfBinaryTooLarge(method: string, path: string, size: number): never {
    throw new KrosApiError(
      `Binary response for ${method} ${path} exceeds the ${MAX_BINARY_RESPONSE_BYTES} byte limit (${size} bytes).`,
      { status: 0, method, path },
    );
  }

  private async readBinaryLimited(response: Response, method: string, path: string): Promise<Buffer> {
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_BINARY_RESPONSE_BYTES) {
      this.throwIfBinaryTooLarge(method, path, declared);
    }
    if (!response.body) {
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.byteLength > MAX_BINARY_RESPONSE_BYTES) {
        this.throwIfBinaryTooLarge(method, path, bytes.byteLength);
      }
      return bytes;
    }
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let received = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > MAX_BINARY_RESPONSE_BYTES) {
          await reader.cancel();
          this.throwIfBinaryTooLarge(method, path, received);
        }
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks, received);
  }

  /** Downloads a binary or text document (PDF, XML, attachment content). */
  async requestBinary(options: Omit<RequestOptions, "binary" | "body">): Promise<BinaryPayload> {
    const method = options.method ?? "GET";
    const response = await this.send({ ...options, binary: true });
    if (!response.ok) {
      const body = await this.parseBody(response);
      this.throwIfFailed(response, method, options.path, body);
    }
    const bytes = await this.readBinaryLimited(response, method, options.path);
    return {
      bytes,
      contentType: response.headers.get("content-type")?.split(";")[0]?.trim() || "application/octet-stream",
      filename: filenameFromDisposition(response.headers.get("content-disposition")),
    };
  }

  get<T = unknown>(path: string, query?: Query): Promise<T> {
    return this.request<T>({ method: "GET", path, query });
  }

  post<T = unknown>(path: string, body?: unknown, query?: Query): Promise<T> {
    return this.request<T>({ method: "POST", path, query, body });
  }

  put<T = unknown>(path: string, body?: unknown, query?: Query): Promise<T> {
    return this.request<T>({ method: "PUT", path, query, body });
  }

  getBinary(path: string, query?: Query, accept?: string): Promise<BinaryPayload> {
    return this.requestBinary({ method: "GET", path, query, accept });
  }

  /** Uploads a multipart attachment. `file` is the raw bytes. */
  async uploadAttachment(
    path: string,
    file: { filename: string; mimeType: string; bytes: Buffer },
    data?: Record<string, unknown>,
  ): Promise<unknown> {
    if (!path.startsWith("/api/")) {
      throw new KrosConfigError(`Unsupported API path (must start with /api/): ${path}`);
    }
    if (file.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
      throw new KrosConfigError(`Attachment exceeds the 10 MB KROS limit (${file.bytes.byteLength} bytes).`);
    }
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(file.bytes)], { type: file.mimeType }), file.filename);
    if (data && Object.keys(data).length) {
      form.append("data", new Blob([JSON.stringify(data)], { type: "application/json" }));
    }
    const url = `${this.baseUrl}${path}`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${this.getToken()}`,
          "User-Agent": this.userAgent,
        },
        body: form,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new KrosApiError(`Network error calling POST ${path}: ${reason}`, { status: 0, method: "POST", path });
    }
    const body = await this.parseBody(response);
    this.throwIfFailed(response, "POST", path, body);
    return body;
  }
}
