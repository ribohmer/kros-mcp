import { z } from "zod";
import { pathSegment } from "../client.js";
import { confirmFlag, decodeBase64File, formatAttachmentResult, requireConfirm, uuidId } from "./common.js";
import { defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";

const evidence = z
  .string()
  .min(1)
  .describe("Document evidence. Listing currently supports `expenses`. Upload supports `invoices` and `expenses`.");

export const attachmentTools: ToolDefinition[] = [
  defineReadTool({
    name: "kros_attachments_list",
    title: "List document attachments",
    description:
      "Lists attachment metadata of a document (GET /api/attachments/{evidence}/{documentId}). The OpenAPI currently documents evidence `expenses`. Limited to 3 req/s.",
    endpoint: "GET /api/attachments/{evidence}/{documentId}",
    inputSchema: {
      evidence,
      documentId: z.string().min(1).describe("Document id. Expenses use a Guid."),
    },
    handler: (args, client) =>
      client.get(
        `/api/attachments/${pathSegment(String(args.evidence), "evidence")}/${pathSegment(String(args.documentId), "documentId")}`,
      ),
  }),
  defineReadTool({
    name: "kros_attachment_download",
    title: "Download attachment content",
    description:
      "Downloads one attachment (GET /api/attachments/{evidence}/{documentId}/{attachmentId}/content). " +
      "Returns a short text summary plus the file as an MCP embedded resource. Limited to 3 req/s.",
    endpoint: "GET /api/attachments/{evidence}/{documentId}/{attachmentId}/content",
    inputSchema: {
      evidence,
      documentId: z.string().min(1),
      attachmentId: uuidId("Attachment id."),
    },
    handler: (args, client) =>
      client.getBinary(
        `/api/attachments/${pathSegment(String(args.evidence), "evidence")}/${pathSegment(String(args.documentId), "documentId")}/${pathSegment(String(args.attachmentId), "attachmentId")}/content`,
      ),
    formatResult: (result, args) =>
      formatAttachmentResult(
        `Attachment ${args.attachmentId}`,
        `kros://attachment/${args.evidence}/${args.documentId}/${args.attachmentId}`,
        result as never,
      ),
  }),
  defineWriteTool({
    name: "kros_attachment_upload",
    title: "Upload a document attachment",
    description:
      "Uploads a file to an invoice or expense (POST /api/attachments/{evidence}/{documentId}, multipart/form-data, max 10 MB). " +
      "Allowed types: PDF, PNG, JPEG, CSV, XLSX, ODS. A file whose name already exists (case-insensitive) replaces that attachment, so confirm: true is required. Limited to 3 req/s.",
    endpoint: "POST /api/attachments/{evidence}/{documentId}",
    annotations: { destructiveHint: true },
    inputSchema: {
      evidence: z.enum(["invoices", "expenses"]).describe("invoices or expenses."),
      documentId: z.string().min(1),
      filename: z.string().min(1).describe("File name including extension."),
      mimeType: z.string().min(1).describe("MIME type, e.g. application/pdf."),
      contentBase64: z.string().min(1).describe("File content encoded as base64."),
      externalId: z.string().optional(),
      isDocumentPrint: z.boolean().optional().describe("When true (PDF only), replaces the generated invoice print."),
      confirm: confirmFlag,
    },
    handler: async (args, client) => {
      requireConfirm(args, "kros_attachment_upload");
      const bytes = decodeBase64File(String(args.contentBase64));
      const data: Record<string, unknown> = {};
      if (args.externalId !== undefined) data.externalId = args.externalId;
      if (args.isDocumentPrint !== undefined) data.isDocumentPrint = args.isDocumentPrint;
      return client.uploadAttachment(
        `/api/attachments/${pathSegment(String(args.evidence), "evidence")}/${pathSegment(String(args.documentId), "documentId")}`,
        { filename: String(args.filename), mimeType: String(args.mimeType), bytes },
        data,
      );
    },
  }),
];
