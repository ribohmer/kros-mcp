import { describe, expect, it } from "vitest";
import { ALL_TOOLS, selectTools } from "../src/tools/registry.js";
import { ALL_ENV, WRITE_ENV, connect, recordingClient } from "./helpers.js";

const READ_NAMES = ALL_TOOLS.filter((t) => t.risk === "read").map((t) => t.name).sort();
const WRITE_NAMES = ALL_TOOLS.filter((t) => t.risk === "write").map((t) => t.name).sort();

describe("write and destructive gating", () => {
  it("hides write and destructive tools unless the matching flags are set", async () => {
    const readOnly = await connect(recordingClient().client);
    const readNames = (await readOnly.listTools()).tools.map((t) => t.name);
    expect(readNames).not.toContain("kros_invoice_create");
    expect(readNames).not.toContain("kros_invoice_send");

    const write = await connect(recordingClient(WRITE_ENV).client, WRITE_ENV);
    const writeNames = (await write.listTools()).tools.map((t) => t.name).sort();
    expect(writeNames).toEqual([...READ_NAMES, ...WRITE_NAMES].sort());
    expect(writeNames).not.toContain("kros_invoice_send");

    const all = await connect(recordingClient(ALL_ENV).client, ALL_ENV);
    expect((await all.listTools()).tools.map((t) => t.name)).toContain("kros_invoice_send");
  });

  it("does not register destructive tools when only destructive is set", () => {
    const names = selectTools({ allowWrite: false, allowDestructive: true }).map((t) => t.name);
    expect(names).not.toContain("kros_invoice_send");
  });

  it("creates an invoice without confirm when no documentNumber is set", async () => {
    const { client, calls } = recordingClient(WRITE_ENV, { status: 202, body: JSON.stringify({ requestId: "req-1" }) });
    const mcp = await connect(client, WRITE_ENV);
    const res = await mcp.callTool({
      name: "kros_invoice_create",
      arguments: { data: { issueDate: "2026-01-15", vatPayerType: 1 } },
    });
    expect(res.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ data: { issueDate: "2026-01-15", vatPayerType: 1 } });
    expect((res.content as { text: string }[])[0]!.text).toMatch(/requestId/);
  });

  it("refuses overwrite without confirm: true and does not call HTTP", async () => {
    const { client, calls } = recordingClient(WRITE_ENV);
    const mcp = await connect(client, WRITE_ENV);
    const res = await mcp.callTool({
      name: "kros_invoice_create",
      arguments: { data: { issueDate: "2026-01-15", vatPayerType: 1, documentNumber: "2026001" } },
    });
    expect(res.isError).toBe(true);
    expect((res.content as { text: string }[])[0]!.text).toMatch(/confirm: true/);
    expect(calls).toHaveLength(0);
  });

  it("refuses invoice send unless confirm is true, before any HTTP call", async () => {
    const { client, calls } = recordingClient(ALL_ENV);
    const mcp = await connect(client, ALL_ENV);
    const missing = await mcp.callTool({ name: "kros_invoice_send", arguments: { id: 12 } });
    expect(missing.isError).toBe(true);
    expect(calls).toHaveLength(0);

    const denied = await mcp.callTool({ name: "kros_invoice_send", arguments: { id: 12, confirm: false } });
    expect(denied.isError).toBe(true);
    expect(calls).toHaveLength(0);

    const allowed = await mcp.callTool({ name: "kros_invoice_send", arguments: { id: 12, confirm: true } });
    expect(allowed.isError).toBeFalsy();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api-economy.kros.sk/api/invoices/12/send");
  });

  it("refuses expense update and attachment upload without confirm", async () => {
    const { client, calls } = recordingClient(WRITE_ENV);
    const mcp = await connect(client, WRITE_ENV);
    const expense = await mcp.callTool({
      name: "kros_expense_update",
      arguments: { id: "11111111-1111-4111-8111-111111111111", data: { documentType: 10 } },
    });
    expect(expense.isError).toBe(true);
    const upload = await mcp.callTool({
      name: "kros_attachment_upload",
      arguments: {
        evidence: "expenses",
        documentId: "11111111-1111-4111-8111-111111111111",
        filename: "a.pdf",
        mimeType: "application/pdf",
        contentBase64: Buffer.from("%PDF").toString("base64"),
      },
    });
    expect(upload.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});
