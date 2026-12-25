import { z } from "zod";
import { pathSegment } from "../client.js";
import {
  ASYNC_202_NOTE,
  confirmFlag,
  documentData,
  documentList,
  pagination,
  pick,
  requireConfirm,
  uuidId,
  wrapAccepted,
} from "./common.js";
import { defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";

const expenseListQuery = [
  "DocumentType",
  "LastModifiedTimestamp",
  "IssueDateFrom",
  "IssueDateTo",
  "DueDateFrom",
  "DueDateTo",
  "DeliveryDateFrom",
  "DeliveryDateTo",
  "ReceivedDateFrom",
  "ReceivedDateTo",
  "PaymentStatus",
  "TotalPriceInclVatFrom",
  "TotalPriceInclVatTo",
  "NumberingSequence",
  "ExternalId",
  "Top",
  "Skip",
] as const;

export const expenseTools: ToolDefinition[] = [
  defineReadTool({
    name: "kros_expenses_list",
    title: "List expenses",
    description:
      "Lists received documents / expenses (GET /api/expenses), including received e-invoices. Pagination: Top (default/max 100), Skip, LastModifiedTimestamp.",
    endpoint: "GET /api/expenses",
    inputSchema: {
      ...pagination,
      DocumentType: z.string().optional().describe("10 ReceivedInvoice, 11 Receipt, and other KROS expense types."),
      IssueDateFrom: z.string().optional(),
      IssueDateTo: z.string().optional(),
      DueDateFrom: z.string().optional(),
      DueDateTo: z.string().optional(),
      DeliveryDateFrom: z.string().optional(),
      DeliveryDateTo: z.string().optional(),
      ReceivedDateFrom: z.string().optional(),
      ReceivedDateTo: z.string().optional(),
      PaymentStatus: z.string().optional(),
      TotalPriceInclVatFrom: z.number().optional(),
      TotalPriceInclVatTo: z.number().optional(),
      NumberingSequence: z.string().optional(),
      ExternalId: z.string().max(255).optional(),
    },
    handler: (args, client) => client.get("/api/expenses", pick(args, expenseListQuery)),
  }),
  defineReadTool({
    name: "kros_expense_get",
    title: "Get expense",
    description: "Returns one expense by Guid (GET /api/expenses/{id}).",
    endpoint: "GET /api/expenses/{id}",
    inputSchema: { id: uuidId("Expense Guid.") },
    handler: (args, client) => client.get(`/api/expenses/${pathSegment(String(args.id), "id")}`),
  }),
  defineWriteTool({
    name: "kros_expense_create",
    title: "Create an expense",
    description:
      "Creates one expense synchronously (POST /api/expenses). Every call creates a new expense, even if documentNumber already exists. Totals are computed from journalItems. Validation failures return 422.",
    endpoint: "POST /api/expenses",
    inputSchema: { data: documentData },
    handler: (args, client) => client.post("/api/expenses", { data: args.data }),
  }),
  defineWriteTool({
    name: "kros_expenses_batch",
    title: "Upload expenses in batch",
    description:
      `Creates up to 100 expenses asynchronously (POST /api/expenses/batch). ${ASYNC_202_NOTE} ` +
      "Every item creates a new expense. Resending the whole batch duplicates already created items.",
    endpoint: "POST /api/expenses/batch",
    inputSchema: { data: documentList },
    handler: async (args, client) => wrapAccepted(await client.post("/api/expenses/batch", { data: args.data })),
  }),
  defineWriteTool({
    name: "kros_expense_update",
    title: "Replace an expense",
    description:
      "Replaces the content of an existing expense (PUT /api/expenses/{id}). documentType cannot change. This is a full overwrite, so confirm: true is required. Validation failures return 422; a locked document returns 409.",
    endpoint: "PUT /api/expenses/{id}",
    annotations: { destructiveHint: true, idempotentHint: true },
    inputSchema: { id: uuidId("Expense Guid."), data: documentData, confirm: confirmFlag },
    handler: async (args, client) => {
      requireConfirm(args, "kros_expense_update");
      return client.put(`/api/expenses/${pathSegment(String(args.id), "id")}`, { data: args.data });
    },
  }),
];
