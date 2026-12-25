import { describe, expect, it } from "vitest";
import { formatAttachmentResult, formatPdfResult, formatXmlResult } from "../src/tools/common.js";
import { connect, recordingClient } from "./helpers.js";

const PDF = Buffer.from("%PDF-1.4\n");
const XML = Buffer.from('<?xml version="1.0"?><Invoice/>');

describe("embedded resources", () => {
  it("formats PDF, XML and attachment resources without putting base64 in the text block", () => {
    const pdf = formatPdfResult("Invoice 9 report 17", "kros://invoice/9/report-17.pdf", {
      bytes: PDF,
      contentType: "application/pdf",
    });
    expect(pdf.content[0]).toMatchObject({ type: "text" });
    expect((pdf.content[0] as { text: string }).text).not.toContain(PDF.toString("base64"));
    expect(pdf.content[1]).toMatchObject({
      type: "resource",
      resource: { mimeType: "application/pdf", blob: PDF.toString("base64") },
    });

    const xml = formatXmlResult("Invoice 9", "kros://invoice/9/einvoice-bis3.xml", {
      bytes: XML,
      contentType: "application/xml",
    });
    expect(xml.content[1]).toMatchObject({
      type: "resource",
      resource: { mimeType: "application/xml", text: XML.toString("utf8") },
    });

    const att = formatAttachmentResult("Attachment x", "kros://attachment/expenses/d/a", {
      bytes: PDF,
      contentType: "application/pdf",
    });
    expect(att.content[1]).toMatchObject({ type: "resource", resource: { blob: PDF.toString("base64") } });
  });

  it("returns invoice PDF, BIS3 XML and attachment content as embedded resources over MCP", async () => {
    const pdfClient = recordingClient(undefined, {
      body: PDF,
      headers: { "Content-Type": "application/pdf" },
    });
    const mcpPdf = await connect(pdfClient.client);
    const pdfRes = await mcpPdf.callTool({ name: "kros_invoice_pdf", arguments: { id: 9, reportId: 17 } });
    expect(pdfRes.isError).toBeFalsy();
    const pdfContent = pdfRes.content as Array<{ type: string; text?: string; resource?: { blob?: string; mimeType?: string } }>;
    expect(pdfContent[0]?.text).toMatch(/Invoice 9 report 17 PDF/);
    expect(pdfContent[0]?.text).not.toContain(PDF.toString("base64"));
    expect(pdfContent[1]?.resource?.mimeType).toBe("application/pdf");
    expect(pdfContent[1]?.resource?.blob).toBe(PDF.toString("base64"));

    const xmlClient = recordingClient(undefined, {
      body: XML,
      headers: { "Content-Type": "application/xml" },
    });
    const mcpXml = await connect(xmlClient.client);
    const xmlRes = await mcpXml.callTool({ name: "kros_invoice_einvoice_bis3", arguments: { id: 9 } });
    expect(xmlRes.isError).toBeFalsy();
    const xmlContent = xmlRes.content as Array<{ type: string; resource?: { text?: string; mimeType?: string } }>;
    expect(xmlContent[1]?.resource?.mimeType).toBe("application/xml");
    expect(xmlContent[1]?.resource?.text).toBe(XML.toString("utf8"));

    const attClient = recordingClient(undefined, {
      body: PDF,
      headers: { "Content-Type": "application/pdf" },
    });
    const mcpAtt = await connect(attClient.client);
    const attRes = await mcpAtt.callTool({
      name: "kros_attachment_download",
      arguments: {
        evidence: "expenses",
        documentId: "11111111-1111-4111-8111-111111111111",
        attachmentId: "22222222-2222-4222-8222-222222222222",
      },
    });
    expect(attRes.isError).toBeFalsy();
    const attContent = attRes.content as Array<{ type: string; resource?: { blob?: string } }>;
    expect(attContent[1]?.type).toBe("resource");
    expect(attContent[1]?.resource?.blob).toBe(PDF.toString("base64"));
  });
});
