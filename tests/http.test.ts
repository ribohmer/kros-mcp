import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { MAX_REQUEST_BODY_BYTES, startHttpServer, type HttpServerHandle } from "../src/http.js";

const TOKEN = "http-test-token";

function mockFetch(response: unknown = { ok: true }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(response), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

async function withServer(fetchImpl: typeof fetch, fn: (handle: HttpServerHandle) => Promise<void>): Promise<void> {
  const handle = await startHttpServer({
    host: "127.0.0.1",
    port: 0,
    fetch: fetchImpl,
    processEnv: { NODE_ENV: "test" },
  });
  try {
    await fn(handle);
  } finally {
    await handle.close();
  }
}

async function connectMcp(port: number, headers: Record<string, string> = {}) {
  const client = new Client({ name: "http-test", version: "0.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
    requestInit: { headers },
  });
  await client.connect(transport);
  return { client, transport };
}

describe("HTTP transport", () => {
  it("GET /health returns 200 with service metadata", async () => {
    const { fetchImpl } = mockFetch();
    await withServer(fetchImpl, async (handle) => {
      const res = await fetch(`http://127.0.0.1:${handle.port}/health`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "ok", service: "kros-mcp", version: "0.1.0" });
    });
  });

  it("returns 405 for GET and DELETE on /mcp", async () => {
    const { fetchImpl } = mockFetch();
    await withServer(fetchImpl, async (handle) => {
      const get = await fetch(`http://127.0.0.1:${handle.port}/mcp`, { headers: { Accept: "text/event-stream" } });
      expect(get.status).toBe(405);
      const del = await fetch(`http://127.0.0.1:${handle.port}/mcp`, { method: "DELETE" });
      expect(del.status).toBe(405);
    });
  });

  it("lists 32 read-only tools by default, even without credentials", async () => {
    const { fetchImpl, calls } = mockFetch();
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port);
      try {
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(32);
        for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);
        expect(calls).toHaveLength(0);
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("lists write tools when X-KROS-Allow-Write is 1 and hides send", async () => {
    const { fetchImpl } = mockFetch();
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port, { "X-KROS-Allow-Write": "1" });
      try {
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(51);
        expect(tools.map((t) => t.name)).toContain("kros_invoice_create");
        expect(tools.map((t) => t.name)).not.toContain("kros_invoice_send");
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("lists all 52 tools when write and destructive headers are enabled", async () => {
    const { fetchImpl } = mockFetch();
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port, {
        "X-KROS-Allow-Write": "true",
        "X-KROS-Allow-Destructive": "1",
      });
      try {
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(52);
        expect(tools.map((t) => t.name)).toContain("kros_invoice_send");
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("passes the per-request token and never uses process env credentials", async () => {
    const { fetchImpl, calls } = mockFetch({ verified: true });
    const previous = process.env.KROS_API_TOKEN;
    process.env.KROS_API_TOKEN = "env-token-should-not-be-used";
    try {
      await withServer(fetchImpl, async (handle) => {
        const { client, transport } = await connectMcp(handle.port, {
          "X-KROS-API-Token": TOKEN,
          "X-KROS-API-Base-Url": "https://evil.example",
        });
        try {
          const result = await client.callTool({ name: "kros_auth_check", arguments: {} });
          expect(result.isError).toBeFalsy();
          expect(calls[0]!.url).toBe("https://api-economy.kros.sk/api/auth/check");
          expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
        } finally {
          await transport.close();
          await client.close();
        }

        const missing = await connectMcp(handle.port);
        try {
          const result = await missing.client.callTool({ name: "kros_auth_check", arguments: {} });
          expect(result.isError).toBe(true);
          expect((result.content as { text: string }[])[0]!.text).toMatch(/X-KROS-API-Token/);
        } finally {
          await missing.transport.close();
          await missing.client.close();
        }
      });
    } finally {
      if (previous === undefined) delete process.env.KROS_API_TOKEN;
      else process.env.KROS_API_TOKEN = previous;
    }
  });

  it("refuses invoice send over HTTP unless confirm is true", async () => {
    const { fetchImpl, calls } = mockFetch({ id: 12, outcome: "queued" });
    await withServer(fetchImpl, async (handle) => {
      const { client, transport } = await connectMcp(handle.port, {
        "X-KROS-API-Token": TOKEN,
        "X-KROS-Allow-Write": "1",
        "X-KROS-Allow-Destructive": "1",
      });
      try {
        const denied = await client.callTool({ name: "kros_invoice_send", arguments: { id: 12 } });
        expect(denied.isError).toBe(true);
        expect(calls).toHaveLength(0);
        const allowed = await client.callTool({ name: "kros_invoice_send", arguments: { id: 12, confirm: true } });
        expect(allowed.isError).toBeFalsy();
        expect(calls).toHaveLength(1);
      } finally {
        await transport.close();
        await client.close();
      }
    });
  });

  it("accepts a JSON body larger than 1 MiB and smaller than the 16 MiB cap", async () => {
    const { fetchImpl } = mockFetch();
    await withServer(fetchImpl, async (handle) => {
      const body = "x".repeat(1_048_577);
      const res = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body,
      });
      expect(res.status).not.toBe(413);
      expect(res.status).toBe(400);
    });
  });

  it("rejects oversized POST bodies", async () => {
    const { fetchImpl } = mockFetch();
    await withServer(fetchImpl, async (handle) => {
      const body = "x".repeat(MAX_REQUEST_BODY_BYTES + 1);
      const res = await fetch(`http://127.0.0.1:${handle.port}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body,
      });
      expect(res.status).toBe(413);
    });
  });
});
