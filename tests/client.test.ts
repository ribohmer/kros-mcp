import { describe, expect, it, vi } from "vitest";
import { KrosClient, MAX_BINARY_RESPONSE_BYTES, buildQueryString, pathSegment } from "../src/client.js";
import { KrosApiError, KrosConfigError, extractApiMessage, statusHint } from "../src/errors.js";

const ENV = { KROS_API_TOKEN: "tok", NODE_ENV: "test" };

function mockFetch(status: number, body: string, headers: Record<string, string> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body, { status, headers });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

describe("KrosClient errors", () => {
  it.each([
    [401, /Unauthorized/],
    [402, /licence/],
    [403, /Forbidden/],
    [404, /Not Found/],
    [409, /120 seconds/],
    [422, /validation/],
    [429, /rate limit/],
  ] as const)("maps HTTP %s cleanly", async (status, pattern) => {
    const { fn } = mockFetch(status, '{"message":"nope"}');
    const client = new KrosClient({ env: ENV, fetch: fn });
    const err: unknown = await client.get("/api/invoices").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KrosApiError);
    expect((err as KrosApiError).status).toBe(status);
    expect((err as KrosApiError).message).toMatch(pattern);
    expect((err as KrosApiError).message).toContain("nope");
  });

  it("extracts messages from validation bodies", () => {
    expect(extractApiMessage({ errors: [{ propertyPath: "data", errorMessage: "bad" }] })).toContain("propertyPath");
    expect(statusHint(402)).toMatch(/licence/);
  });

  it("returns binary payloads", async () => {
    const pdf = Buffer.from("%PDF-1.4\n");
    const client = new KrosClient({
      env: ENV,
      fetch: (async () => new Response(pdf, { status: 200, headers: { "Content-Type": "application/pdf" } })) as typeof fetch,
    });
    const payload = await client.getBinary("/api/invoices/1/reports/17");
    expect(payload.bytes.equals(pdf)).toBe(true);
    expect(payload.contentType).toBe("application/pdf");
  });

  it("rejects a binary response whose Content-Length exceeds the memory cap", async () => {
    const client = new KrosClient({
      env: ENV,
      fetch: (async () =>
        new Response(Buffer.from("%PDF"), {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Length": String(MAX_BINARY_RESPONSE_BYTES + 1),
          },
        })) as typeof fetch,
    });
    await expect(client.getBinary("/api/invoices/1/reports/17")).rejects.toThrow(/exceeds the .* byte limit/);
  });

  it("rejects a binary response whose streamed bytes exceed the memory cap", async () => {
    const oversized = Buffer.alloc(MAX_BINARY_RESPONSE_BYTES + 1, 1);
    const client = new KrosClient({
      env: ENV,
      fetch: (async () => new Response(oversized, { status: 200, headers: { "Content-Type": "application/pdf" } })) as typeof fetch,
    });
    await expect(client.getBinary("/api/invoices/1/reports/17")).rejects.toThrow(/exceeds the .* byte limit/);
  });
});

describe("query and path helpers", () => {
  it("serializes query values and skips empties", () => {
    expect(buildQueryString({ Top: 10, Skip: 0, ExternalId: undefined })).toBe("Top=10&Skip=0");
    expect(buildQueryString({ Name: "a b" })).toBe("Name=a%20b");
  });

  it("encodes path segments and rejects traversal", () => {
    expect(pathSegment("expenses")).toBe("expenses");
    expect(pathSegment(42)).toBe("42");
    for (const bad of ["../x", "..", ".", "a/b", "a?b", ""]) {
      expect(() => pathSegment(bad, "x")).toThrow(KrosConfigError);
    }
  });
});
