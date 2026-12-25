import { describe, expect, it, vi } from "vitest";
import { KrosClient } from "../src/client.js";
import { KrosConfigError } from "../src/errors.js";
import { connect, ENV, recordingClient } from "./helpers.js";

describe("KROS auth", () => {
  it("starts without a token and fails only when a tool needs it", async () => {
    const fetch = vi.fn() as unknown as typeof globalThis.fetch;
    const mcp = await connect(new KrosClient({ env: { NODE_ENV: "test" }, fetch }), {});
    const listed = await mcp.listTools();
    expect(listed.tools.length).toBeGreaterThan(0);
    const res = await mcp.callTool({ name: "kros_auth_check", arguments: {} });
    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0]!.text).toMatch(/Missing KROS credentials/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends Authorization Bearer on authenticated requests", async () => {
    const { client, calls } = recordingClient(ENV, { body: "" });
    const mcp = await connect(client);
    const res = await mcp.callTool({ name: "kros_auth_check", arguments: {} });
    expect(res.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api-economy.kros.sk/api/auth/check");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer test-token");
  });

  it("refuses live fetch when NODE_ENV=test and no mock is injected", async () => {
    const client = new KrosClient({ env: { KROS_API_TOKEN: "x", NODE_ENV: "test" } });
    await expect(client.get("/api/auth/check")).rejects.toThrow(/Refusing to call the live KROS API/);
  });

  it("reports a missing token from getToken", () => {
    expect(() => new KrosClient({ env: {} }).getToken()).toThrow(KrosConfigError);
  });
});
