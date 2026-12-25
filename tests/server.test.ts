import { describe, expect, it } from "vitest";
import { KrosClient } from "../src/client.js";
import { ALL_TOOLS, isToolAllowed, policyFromEnv, selectTools } from "../src/tools/registry.js";
import { connect, ENV, recordingClient } from "./helpers.js";

const READ_NAMES = ALL_TOOLS.filter((t) => t.risk === "read").map((t) => t.name).sort();
const WRITE_NAMES = ALL_TOOLS.filter((t) => t.risk === "write").map((t) => t.name).sort();
const DESTRUCTIVE_NAMES = ALL_TOOLS.filter((t) => t.risk === "destructive").map((t) => t.name).sort();

describe("tool registry", () => {
  it("covers all 52 KROS OpenAPI operations", () => {
    expect(ALL_TOOLS).toHaveLength(52);
    expect(new Set(ALL_TOOLS.map((t) => t.endpoint)).size).toBe(52);
  });

  it("marks every read tool with read-only annotations", () => {
    expect(READ_NAMES).toHaveLength(32);
    for (const t of ALL_TOOLS.filter((x) => x.risk === "read")) {
      expect(t.annotations.readOnlyHint).toBe(true);
      expect(t.annotations.destructiveHint).toBe(false);
      expect(t.annotations.idempotentHint).toBe(true);
    }
  });

  it("gates write and destructive tiers", () => {
    expect(policyFromEnv({})).toEqual({ allowWrite: false, allowDestructive: false });
    expect(isToolAllowed({ risk: "write" }, { allowWrite: false, allowDestructive: true })).toBe(false);
    expect(isToolAllowed({ risk: "destructive" }, { allowWrite: true, allowDestructive: false })).toBe(false);
    expect(selectTools({ allowWrite: true, allowDestructive: true })).toHaveLength(52);
    expect(WRITE_NAMES.length).toBe(19);
    expect(DESTRUCTIVE_NAMES).toEqual(["kros_invoice_send"]);
  });

  it("marks overwrite-capable write tools with destructiveHint", () => {
    const overwrite = [
      "kros_invoice_create",
      "kros_invoices_batch",
      "kros_proforma_invoice_create",
      "kros_proforma_invoices_batch",
      "kros_received_order_create",
      "kros_received_orders_batch",
      "kros_delivery_notes_batch",
      "kros_expense_update",
      "kros_attachment_upload",
    ];
    for (const name of overwrite) {
      const tool = ALL_TOOLS.find((t) => t.name === name);
      expect(tool?.annotations.destructiveHint).toBe(true);
    }
    expect(ALL_TOOLS.find((t) => t.name === "kros_delivery_note_create")?.annotations.destructiveHint).toBe(false);
    expect(ALL_TOOLS.find((t) => t.name === "kros_expense_create")?.annotations.destructiveHint).toBe(false);
  });
});

describe("MCP server", () => {
  it("lists only read-only tools by default, even without credentials", async () => {
    const mcp = await connect(new KrosClient({ env: { NODE_ENV: "test" } }), {});
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(READ_NAMES);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.inputSchema.type).toBe("object");
    }
    expect(tools.map((t) => t.name)).not.toContain("kros_invoice_create");
    expect(tools.map((t) => t.name)).not.toContain("kros_invoice_send");
  });

  it("calls read tools against the mocked KROS API", async () => {
    const { client, calls } = recordingClient();
    const mcp = await connect(client);
    const res = await mcp.callTool({
      name: "kros_invoices_list",
      arguments: { Top: 10, Skip: 0, LastModifiedTimestamp: "2026-01-01T00:00:00" },
    });
    expect(res.isError).toBeFalsy();
    expect(calls[0]!.url).toBe(
      "https://api-economy.kros.sk/api/invoices?LastModifiedTimestamp=2026-01-01T00%3A00%3A00&Top=10&Skip=0",
    );
  });

  it("surfaces API errors as tool errors", async () => {
    const { client } = recordingClient(ENV, { status: 401, body: '{"message":"bad token"}' });
    const mcp = await connect(client);
    const res = await mcp.callTool({ name: "kros_warehouses_list", arguments: {} });
    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0]!.text).toMatch(/HTTP 401/);
  });

  it("blocks path traversal in identifiers", async () => {
    const { client, calls } = recordingClient();
    const mcp = await connect(client);
    const res = await mcp.callTool({ name: "kros_invoice_get", arguments: { id: "../x" } });
    expect(res.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});
