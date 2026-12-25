import { z } from "zod";
import { pathSegment } from "../client.js";
import {
  ASYNC_202_NOTE,
  documentData,
  documentList,
  formatPdfResult,
  idNumber,
  optionalConfirmFlag,
  pagination,
  pick,
  requireConfirmIfOverwrite,
  wrapAccepted,
} from "./common.js";
import { defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";

const proformaListQuery = [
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

const orderListQuery = [
  "ReceivedDateFrom",
  "ReceivedDateTo",
  "DueDateFrom",
  "DueDateTo",
  "ReceivedOrderStatus",
  "Invoice",
  "ExternalOrderNumber",
  "ExtendedFields",
  "NumberingSequence",
  "DocumentNumberFrom",
  "DocumentNumberTo",
  "LastModifiedTimestamp",
  "Top",
  "Skip",
] as const;

const deliveryListQuery = [
  "IssueDateFrom",
  "IssueDateTo",
  "ExternalId",
  "ExtendedFields",
  "NumberingSequence",
  "DocumentNumberFrom",
  "DocumentNumberTo",
  "LastModifiedTimestamp",
  "Top",
  "Skip",
] as const;

const proformaReportId = z
  .union([z.literal(21), z.literal(22), z.literal("21"), z.literal("22")])
  .transform((v) => String(v))
  .describe("Report id: 21 black and white, 22 color.");

const orderReportId = z
  .union([z.literal(16), z.literal(26), z.literal("16"), z.literal("26")])
  .transform((v) => String(v))
  .describe("Report Id: 16 black and white, 26 color.");

const deliveryReportId = z
  .union([z.number().int().positive(), z.string().regex(/^\d+$/)])
  .transform((v) => String(v))
  .describe("Report Id for the delivery note PDF.");

export const documentTools: ToolDefinition[] = [
  defineReadTool({
    name: "kros_proforma_invoices_list",
    title: "List proforma invoices",
    description: "Lists proforma invoices (GET /api/proforma-invoices). Pagination: Top (default/max 100), Skip, LastModifiedTimestamp.",
    endpoint: "GET /api/proforma-invoices",
    inputSchema: {
      ...pagination,
      OrderNumber: z.string().max(20).optional(),
      IssueDateFrom: z.string().optional(),
      IssueDateTo: z.string().optional(),
      PaymentStatus: z.string().optional(),
      DueDateStatus: z.string().optional(),
      NumberingSequence: z.string().max(5).optional(),
      DocumentNumberFrom: z.string().max(20).optional(),
      DocumentNumberTo: z.string().max(20).optional(),
      ExtendedFields: z.string().optional(),
    },
    handler: (args, client) => client.get("/api/proforma-invoices", pick(args, proformaListQuery)),
  }),
  defineReadTool({
    name: "kros_proforma_invoice_get",
    title: "Get proforma invoice",
    description: "Returns one proforma invoice by id (GET /api/proforma-invoices/{id}).",
    endpoint: "GET /api/proforma-invoices/{id}",
    inputSchema: { id: idNumber("Proforma invoice id.") },
    handler: (args, client) => client.get(`/api/proforma-invoices/${pathSegment(String(args.id), "id")}`),
  }),
  defineReadTool({
    name: "kros_proforma_invoice_pdf",
    title: "Download proforma invoice PDF",
    description:
      "Downloads a proforma invoice PDF (GET /api/proforma-invoices/{id}/reports/{reportId}). reportId: 21 black and white, 22 color. Returns an embedded PDF resource.",
    endpoint: "GET /api/proforma-invoices/{id}/reports/{reportId}",
    inputSchema: { id: idNumber("Proforma invoice id."), reportId: proformaReportId },
    handler: (args, client) =>
      client.getBinary(
        `/api/proforma-invoices/${pathSegment(String(args.id), "id")}/reports/${pathSegment(String(args.reportId), "reportId")}`,
        undefined,
        "application/pdf",
      ),
    formatResult: (result, args) =>
      formatPdfResult(
        `Proforma invoice ${args.id} report ${args.reportId}`,
        `kros://proforma-invoice/${args.id}/report-${args.reportId}.pdf`,
        result as never,
      ),
  }),
  defineReadTool({
    name: "kros_proforma_invoice_preview_link",
    title: "Get proforma invoice PDF preview link",
    description: "Returns a URL to the proforma invoice PDF preview.",
    endpoint: "GET /api/proforma-invoices/{id}/reports/{reportId}/previewLink",
    inputSchema: { id: idNumber("Proforma invoice id."), reportId: proformaReportId },
    handler: (args, client) =>
      client.get(
        `/api/proforma-invoices/${pathSegment(String(args.id), "id")}/reports/${pathSegment(String(args.reportId), "reportId")}/previewLink`,
      ),
  }),
  defineWriteTool({
    name: "kros_proforma_invoice_create",
    title: "Create or overwrite a proforma invoice",
    description:
      `Uploads one proforma invoice (POST /api/proforma-invoices). ${ASYNC_202_NOTE} ` +
      "A documentNumber that already exists overwrites the unlocked document and requires confirm: true.",
    endpoint: "POST /api/proforma-invoices",
    annotations: { destructiveHint: true },
    inputSchema: { data: documentData, confirm: optionalConfirmFlag },
    handler: async (args, client) => {
      requireConfirmIfOverwrite(args, "kros_proforma_invoice_create overwrite");
      return wrapAccepted(await client.post("/api/proforma-invoices", { data: args.data }));
    },
  }),
  defineWriteTool({
    name: "kros_proforma_invoices_batch",
    title: "Upload proforma invoices in batch",
    description: `Uploads up to 100 proforma invoices (POST /api/proforma-invoices/batch). ${ASYNC_202_NOTE} Overwrite requires confirm: true.`,
    endpoint: "POST /api/proforma-invoices/batch",
    annotations: { destructiveHint: true },
    inputSchema: { data: documentList, confirm: optionalConfirmFlag },
    handler: async (args, client) => {
      requireConfirmIfOverwrite(args, "kros_proforma_invoices_batch overwrite");
      return wrapAccepted(await client.post("/api/proforma-invoices/batch", { data: args.data }));
    },
  }),
  defineReadTool({
    name: "kros_received_orders_list",
    title: "List received orders",
    description: "Lists received orders (GET /api/received-orders). Pagination: Top (default/max 100), Skip, LastModifiedTimestamp.",
    endpoint: "GET /api/received-orders",
    inputSchema: {
      ...pagination,
      ReceivedDateFrom: z.string().optional(),
      ReceivedDateTo: z.string().optional(),
      DueDateFrom: z.string().optional(),
      DueDateTo: z.string().optional(),
      ReceivedOrderStatus: z.string().optional().describe("0 Pending, 1 Complete, 2 Cancelled, 3 PastDue."),
      Invoice: z.string().optional().describe("1 With invoice, 2 Without invoice."),
      ExternalOrderNumber: z.string().optional(),
      ExtendedFields: z.string().optional().describe("Only allowed value is Items."),
      NumberingSequence: z.string().max(5).optional(),
      DocumentNumberFrom: z.string().max(20).optional(),
      DocumentNumberTo: z.string().max(20).optional(),
    },
    handler: (args, client) => client.get("/api/received-orders", pick(args, orderListQuery)),
  }),
  defineReadTool({
    name: "kros_received_order_get",
    title: "Get received order",
    description: "Returns one received order by id (GET /api/received-orders/{id}).",
    endpoint: "GET /api/received-orders/{id}",
    inputSchema: { id: idNumber("Received order id.") },
    handler: (args, client) => client.get(`/api/received-orders/${pathSegment(String(args.id), "id")}`),
  }),
  defineReadTool({
    name: "kros_received_order_pdf",
    title: "Download received order PDF",
    description:
      "Downloads a received order PDF (GET /api/received-orders/{id}/reports/{reportId}). reportId: 16 black and white, 26 color. Returns an embedded PDF resource.",
    endpoint: "GET /api/received-orders/{id}/reports/{reportId}",
    inputSchema: { id: idNumber("Received order id."), reportId: orderReportId },
    handler: (args, client) =>
      client.getBinary(
        `/api/received-orders/${pathSegment(String(args.id), "id")}/reports/${pathSegment(String(args.reportId), "reportId")}`,
        undefined,
        "application/pdf",
      ),
    formatResult: (result, args) =>
      formatPdfResult(
        `Received order ${args.id} report ${args.reportId}`,
        `kros://received-order/${args.id}/report-${args.reportId}.pdf`,
        result as never,
      ),
  }),
  defineReadTool({
    name: "kros_received_order_preview_link",
    title: "Get received order PDF preview link",
    description: "Returns a URL to the received order PDF preview.",
    endpoint: "GET /api/received-orders/{id}/reports/{reportId}/previewLink",
    inputSchema: { id: idNumber("Received order id."), reportId: orderReportId },
    handler: (args, client) =>
      client.get(
        `/api/received-orders/${pathSegment(String(args.id), "id")}/reports/${pathSegment(String(args.reportId), "reportId")}/previewLink`,
      ),
  }),
  defineWriteTool({
    name: "kros_received_order_create",
    title: "Create or overwrite a received order",
    description:
      `Uploads one received order (POST /api/received-orders). ${ASYNC_202_NOTE} Overwrite by documentNumber requires confirm: true.`,
    endpoint: "POST /api/received-orders",
    annotations: { destructiveHint: true },
    inputSchema: { data: documentData, confirm: optionalConfirmFlag },
    handler: async (args, client) => {
      requireConfirmIfOverwrite(args, "kros_received_order_create overwrite");
      return wrapAccepted(await client.post("/api/received-orders", { data: args.data }));
    },
  }),
  defineWriteTool({
    name: "kros_received_orders_batch",
    title: "Upload received orders in batch",
    description: `Uploads up to 100 received orders (POST /api/received-orders/batch). ${ASYNC_202_NOTE} Overwrite requires confirm: true.`,
    endpoint: "POST /api/received-orders/batch",
    annotations: { destructiveHint: true },
    inputSchema: { data: documentList, confirm: optionalConfirmFlag },
    handler: async (args, client) => {
      requireConfirmIfOverwrite(args, "kros_received_orders_batch overwrite");
      return wrapAccepted(await client.post("/api/received-orders/batch", { data: args.data }));
    },
  }),
  defineReadTool({
    name: "kros_delivery_notes_list",
    title: "List delivery notes",
    description:
      "Lists delivery notes (GET /api/delivery-notes). This path is limited to 3 req/s. Pagination: Top (default/max 100), Skip, LastModifiedTimestamp.",
    endpoint: "GET /api/delivery-notes",
    inputSchema: {
      ...pagination,
      IssueDateFrom: z.string().optional(),
      IssueDateTo: z.string().optional(),
      ExternalId: z.string().max(255).optional(),
      ExtendedFields: z.string().optional().describe("Only allowed value is Items."),
      NumberingSequence: z.string().max(5).optional(),
      DocumentNumberFrom: z.string().max(20).optional(),
      DocumentNumberTo: z.string().max(20).optional(),
    },
    handler: (args, client) => client.get("/api/delivery-notes", pick(args, deliveryListQuery)),
  }),
  defineReadTool({
    name: "kros_delivery_note_get",
    title: "Get delivery note",
    description: "Returns one delivery note by id (GET /api/delivery-notes/{id}). Limited to 3 req/s.",
    endpoint: "GET /api/delivery-notes/{id}",
    inputSchema: { id: idNumber("Delivery note id.") },
    handler: (args, client) => client.get(`/api/delivery-notes/${pathSegment(String(args.id), "id")}`),
  }),
  defineReadTool({
    name: "kros_delivery_note_pdf",
    title: "Download delivery note PDF",
    description: "Downloads a delivery note PDF (GET /api/delivery-notes/{id}/reports/{reportId}). Returns an embedded PDF resource.",
    endpoint: "GET /api/delivery-notes/{id}/reports/{reportId}",
    inputSchema: { id: idNumber("Delivery note id."), reportId: deliveryReportId },
    handler: (args, client) =>
      client.getBinary(
        `/api/delivery-notes/${pathSegment(String(args.id), "id")}/reports/${pathSegment(String(args.reportId), "reportId")}`,
        undefined,
        "application/pdf",
      ),
    formatResult: (result, args) =>
      formatPdfResult(
        `Delivery note ${args.id} report ${args.reportId}`,
        `kros://delivery-note/${args.id}/report-${args.reportId}.pdf`,
        result as never,
      ),
  }),
  defineReadTool({
    name: "kros_delivery_note_preview_link",
    title: "Get delivery note PDF preview link",
    description: "Returns a URL to the delivery note PDF preview.",
    endpoint: "GET /api/delivery-notes/{id}/reports/{reportId}/previewLink",
    inputSchema: { id: idNumber("Delivery note id."), reportId: deliveryReportId },
    handler: (args, client) =>
      client.get(
        `/api/delivery-notes/${pathSegment(String(args.id), "id")}/reports/${pathSegment(String(args.reportId), "reportId")}/previewLink`,
      ),
  }),
  defineWriteTool({
    name: "kros_delivery_note_create",
    title: "Create a delivery note",
    description:
      "Creates one delivery note synchronously (POST /api/delivery-notes/single). Always creates a new document. Limited to 3 req/s. Required field: vatPayerType.",
    endpoint: "POST /api/delivery-notes/single",
    inputSchema: { data: documentData },
    handler: (args, client) => client.post("/api/delivery-notes/single", { data: args.data }),
  }),
  defineWriteTool({
    name: "kros_delivery_notes_batch",
    title: "Upload delivery notes in batch",
    description:
      `Uploads up to 100 delivery notes (POST /api/delivery-notes/batch). ${ASYNC_202_NOTE} ` +
      "Batch upload can overwrite an existing document with the same number and requires confirm: true in that case. Limited to 3 req/s.",
    endpoint: "POST /api/delivery-notes/batch",
    annotations: { destructiveHint: true },
    inputSchema: { data: documentList, confirm: optionalConfirmFlag },
    handler: async (args, client) => {
      requireConfirmIfOverwrite(args, "kros_delivery_notes_batch overwrite");
      return wrapAccepted(await client.post("/api/delivery-notes/batch", { data: args.data }));
    },
  }),
];
