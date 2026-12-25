import { z } from "zod";
import { ASYNC_202_NOTE, documentData, documentList, pagination, pick, wrapAccepted } from "./common.js";
import { defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";

const paymentListQuery = [
  "PaymentDateFrom",
  "PaymentDateTo",
  "AccountId",
  "ExternalId",
  "Iban",
  "LastModifiedTimestamp",
  "Top",
  "Skip",
] as const;

export const paymentTools: ToolDefinition[] = [
  defineReadTool({
    name: "kros_payments_list",
    title: "List payments",
    description:
      "Lists financial transactions added with an account id (GET /api/payments). Payments added only to a document are not returned. Pagination: Top, Skip, LastModifiedTimestamp.",
    endpoint: "GET /api/payments",
    inputSchema: {
      ...pagination,
      PaymentDateFrom: z.string().optional(),
      PaymentDateTo: z.string().optional(),
      AccountId: z.number().int().optional(),
      ExternalId: z.string().optional(),
      Iban: z.string().optional(),
    },
    handler: (args, client) => client.get("/api/payments", pick(args, paymentListQuery)),
  }),
  defineReadTool({
    name: "kros_payment_accounts_list",
    title: "List payment accounts",
    description: "Lists active bank, cash and paywall accounts (GET /api/payments/accounts).",
    endpoint: "GET /api/payments/accounts",
    inputSchema: {},
    handler: (_args, client) => client.get("/api/payments/accounts"),
  }),
  defineWriteTool({
    name: "kros_payments_batch",
    title: "Upload payments in batch",
    description:
      `Uploads up to 100 payments (POST /api/payments/batch). ${ASYNC_202_NOTE} ` +
      "Prefer accountId so KROS creates a financial transaction. Required payment fields: dateOfPayment, sumOfPayment.",
    endpoint: "POST /api/payments/batch",
    inputSchema: { data: documentList },
    handler: async (args, client) => wrapAccepted(await client.post("/api/payments/batch", { data: args.data })),
  }),
  defineWriteTool({
    name: "kros_payment_account_bank_create",
    title: "Create a bank account",
    description: "Creates a bank account with a valid IBAN (POST /api/payments/accounts/bank). Required: name, currency, iban, swift.",
    endpoint: "POST /api/payments/accounts/bank",
    inputSchema: { data: documentData },
    handler: (args, client) => client.post("/api/payments/accounts/bank", { data: args.data }),
  }),
  defineWriteTool({
    name: "kros_payment_account_cash_create",
    title: "Create a cash account",
    description: "Creates a cash account (POST /api/payments/accounts/cash). Required: name, currency.",
    endpoint: "POST /api/payments/accounts/cash",
    inputSchema: { data: documentData },
    handler: (args, client) => client.post("/api/payments/accounts/cash", { data: args.data }),
  }),
  defineWriteTool({
    name: "kros_payment_account_paywall_create",
    title: "Create a paywall account",
    description: "Creates a paywall (POST /api/payments/accounts/paywall). Required: name, currency.",
    endpoint: "POST /api/payments/accounts/paywall",
    inputSchema: { data: documentData },
    handler: (args, client) => client.post("/api/payments/accounts/paywall", { data: args.data }),
  }),
];
