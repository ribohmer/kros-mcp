import { vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { KrosClient } from "../src/client.js";
import { createServer } from "../src/server.js";

export const ENV = { KROS_API_TOKEN: "test-token", NODE_ENV: "test" };
export const WRITE_ENV = { ...ENV, KROS_ALLOW_WRITE: "1" };
export const ALL_ENV = { ...ENV, KROS_ALLOW_WRITE: "1", KROS_ALLOW_DESTRUCTIVE: "true" };

export async function connect(client: KrosClient, env: Record<string, string | undefined> = ENV) {
  const { server } = createServer({ client, env });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const mcp = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(st), mcp.connect(ct)]);
  return mcp;
}

export function recordingClient(
  env: Record<string, string | undefined> = ENV,
  response: { status?: number; body?: string | Buffer; headers?: Record<string, string> } = {},
) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const status = response.status ?? 200;
    const headers = response.headers ?? { "Content-Type": "application/json" };
    if (Buffer.isBuffer(response.body)) {
      return new Response(response.body, { status, headers });
    }
    const body = response.body ?? (status === 204 ? "" : JSON.stringify({ ok: true }));
    return new Response(status === 204 ? null : body, { status, headers });
  }) as unknown as typeof globalThis.fetch;
  return { client: new KrosClient({ env, fetch }), calls };
}
