import { z } from "zod";
import { pathSegment, type KrosClient } from "../client.js";
import {
  ASYNC_202_NOTE,
  confirmFlag,
  documentData,
  documentList,
  formatPdfResult,
  formatXmlResult,
  idNumber,
  optionalConfirmFlag,
  pagination,
  pick,
  requestOptions,
  requireConfirm,
  requireConfirmIfOverwrite,
  wantsSend,
  wrapAccepted,
} from "./common.js";
import { KrosConfigError } from "../errors.js";
import { defineDestructiveTool, defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";

const invoiceListQuery = [
  "DeliveryDateFrom",
  "DeliveryDateTo",
  "ExternalId",
  "OrderNumber",
  "IssueDateFrom",
  "IssueDateTo",
  "PaymentStatus",
  "DueDateStatus",
  "NumberingSequence",
  "DocumentNumberFrom",
  "DocumentNumberTo",
  "LastModifiedTimestamp",
  "ExtendedFields",
  "Top",
  "Skip",
] as const;

function requireDestructiveSend(args: Record<string, unknown>, client: KrosClient, action: string): void {
  if (!wantsSend(args.options)) return;
  if (!client.allowsDestructive()) {
    throw new KrosConfigError(
      `Refusing ${action}: sending an invoice requires destructive mode enabled (KROS_ALLOW_DESTRUCTIVE=1 or X-KROS-Allow-Destructive: 1) plus confirm: true.`,
    );
  }
}

const invoiceReportId = z
  .union([z.literal(17), z.literal(19), z.literal(101), z.literal("17"), z.literal("19"), z.literal("101")])
  .transform((v) => String(v))
  .describe("Report Id: 17 black and white, 19 color, 101 editable report.");

export const invoiceTools: ToolDefinition[] = [
  defineReadTool({
    name: "kros_invoices_list",
    title: "List invoices",
    description:
      "Lists issued invoices (GET /api/invoices). Pagination: Top (default/max 100), Skip, LastModifiedTimestamp. ExtendedFields may include Items, VatBreakdowns, Payments, LinkedDocuments.",
    endpoint: "GET /api/invoices",
    inputSchema: {
      ...pagination,
      DeliveryDateFrom: z.string().optional().describe('Delivery date from, "yyyy-MM-dd".'),
      DeliveryDateTo: z.string().optional().describe('Delivery date to, "yyyy-MM-dd".'),
      ExternalId: z.string().max(255).optional(),
      OrderNumber: z.string().max(20).optional(),
      IssueDateFrom: z.string().optional().describe('Issue date from, "yyyy-MM-dd".'),
      IssueDateTo: z.string().optional().describe('Issue date to, "yyyy-MM-dd".'),
      PaymentStatus: z.string().optional().describe("0 NotPaid, 1 FullyPaid."),
      DueDateStatus: z.string().optional().describe("1 InDue, 2 OverDue."),
      NumberingSequence: z.string().max(5).optional(),
      DocumentNumberFrom: z.string().max(20).optional(),
      DocumentNumberTo: z.string().max(20).optional(),
      ExtendedFields: z.string().optional().describe("Comma-separated: Items, VatBreakdowns, Payments, LinkedDocuments."),
    },
    handler: (args, client) => client.get("/api/invoices", pick(args, invoiceListQuery)),
  }),
  defineReadTool({
    name: "kros_invoice_get",
    title: "Get invoice",
    description: "Returns one issued invoice by numeric id (GET /api/invoices/{id}).",
    endpoint: "GET /api/invoices/{id}",
    inputSchema: { id: idNumber("Invoice id.") },
    handler: (args, client) => client.get(`/api/invoices/${pathSegment(String(args.id), "id")}`),
  }),
  defineReadTool({
    name: "kros_invoice_pdf",
    title: "Download invoice PDF",
    description:
      "Downloads an invoice PDF (GET /api/invoices/{id}/reports/{reportId}). reportId: 17 black and white, 19 color, 101 editable. " +
      "Returns a short text summary plus the PDF as an MCP embedded resource (mimeType application/pdf).",
    endpoint: "GET /api/invoices/{id}/reports/{reportId}",
    inputSchema: { id: idNumber("Invoice id."), reportId: invoiceReportId },
    handler: (args, client) =>
      client.getBinary(
        `/api/invoices/${pathSegment(String(args.id), "id")}/reports/${pathSegment(String(args.reportId), "reportId")}`,
        undefined,
        "application/pdf",
      ),
    formatResult: (result, args) =>
      formatPdfResult(`Invoice ${args.id} report ${args.reportId}`, `kros://invoice/${args.id}/report-${args.reportId}.pdf`, result as never),
  }),
  defineReadTool({
    name: "kros_invoice_preview_link",
    title: "Get invoice PDF preview link",
    description: "Returns a URL to the invoice PDF preview (GET /api/invoices/{id}/reports/{reportId}/previewLink).",
    endpoint: "GET /api/invoices/{id}/reports/{reportId}/previewLink",
    inputSchema: { id: idNumber("Invoice id."), reportId: invoiceReportId },
    handler: (args, client) =>
      client.get(
        `/api/invoices/${pathSegment(String(args.id), "id")}/reports/${pathSegment(String(args.reportId), "reportId")}/previewLink`,
      ),
  }),
  defineReadTool({
    name: "kros_invoice_einvoice_bis3",
    title: "Download invoice Peppol BIS3 XML",
    description:
      "Downloads the Peppol BIS Billing 3.0 XML of an invoice sent as an eInvoice (GET /api/invoices/{id}/reports/einvoiceBis3). " +
      "Returns a short text summary plus the XML as an MCP embedded resource (mimeType application/xml).",
    endpoint: "GET /api/invoices/{id}/reports/einvoiceBis3",
    inputSchema: { id: idNumber("Invoice id.") },
    handler: (args, client) =>
      client.getBinary(`/api/invoices/${pathSegment(String(args.id), "id")}/reports/einvoiceBis3`, undefined, "application/xml"),
    formatResult: (result, args) =>
      formatXmlResult(`Invoice ${args.id}`, `kros://invoice/${args.id}/einvoice-bis3.xml`, result as never),
  }),
  defineWriteTool({
    name: "kros_invoice_create",
    title: "Create or overwrite an invoice",
    description:
      `Uploads one issued invoice (POST /api/invoices). ${ASYNC_202_NOTE} ` +
      "If documentNumber + numberingSequence already exist, KROS overwrites the unlocked document; that path requires confirm: true. " +
      "options.send: true also sends the invoice and requires destructive mode plus confirm: true. Required invoice fields include issueDate and vatPayerType.",
    endpoint: "POST /api/invoices",
    annotations: { destructiveHint: true },
    inputSchema: { data: documentData, options: requestOptions, confirm: optionalConfirmFlag },
    handler: async (args, client) => {
      requireDestructiveSend(args, client, "kros_invoice_create");
      requireConfirmIfOverwrite(args, "kros_invoice_create overwrite or send");
      return wrapAccepted(await client.post("/api/invoices", { data: args.data, ...(args.options ? { options: args.options } : {}) }));
    },
  }),
  defineWriteTool({
    name: "kros_invoices_batch",
    title: "Upload invoices in batch",
    description:
      `Uploads up to 100 invoices (POST /api/invoices/batch). ${ASYNC_202_NOTE} ` +
      "Any item with documentNumber can overwrite an existing document and requires confirm: true. " +
      "options.send: true also sends the invoices and requires destructive mode plus confirm: true.",
    endpoint: "POST /api/invoices/batch",
    annotations: { destructiveHint: true },
    inputSchema: { data: documentList, options: requestOptions, confirm: optionalConfirmFlag },
    handler: async (args, client) => {
      requireDestructiveSend(args, client, "kros_invoices_batch");
      requireConfirmIfOverwrite(args, "kros_invoices_batch overwrite or send");
      return wrapAccepted(await client.post("/api/invoices/batch", { data: args.data, ...(args.options ? { options: args.options } : {}) }));
    },
  }),
  defineDestructiveTool({
    name: "kros_invoice_send",
    title: "Send an invoice",
    description:
      "Sends an issued invoice by e-mail and, for an eFaktúra, through Peppol (POST /api/invoices/{id}/send). " +
      "There is no idempotency key: a later call can send the e-mail again. Requires confirm: true. " +
      "202 Accepted means the invoice is queued; delivery is asynchronous. Optional body fields: to, cc, bcc, subject, text.",
    endpoint: "POST /api/invoices/{id}/send",
    inputSchema: {
      id: idNumber("Invoice id."),
      to: z.array(z.string().min(1)).optional().describe("Recipients; the first is the main recipient."),
      cc: z.array(z.string().min(1)).optional(),
      bcc: z.array(z.string().min(1)).optional(),
      subject: z.string().optional(),
      text: z.string().optional(),
      confirm: confirmFlag,
    },
    handler: async (args, client) => {
      requireConfirm(args, "kros_invoice_send");
      const body: Record<string, unknown> = {};
      for (const key of ["to", "cc", "bcc", "subject", "text"] as const) {
        if (args[key] !== undefined) body[key] = args[key];
      }
      return wrapAccepted(await client.post(`/api/invoices/${pathSegment(String(args.id), "id")}/send`, body));
    },
  }),
];
