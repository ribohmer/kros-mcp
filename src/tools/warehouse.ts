import { z } from "zod";
import { pathSegment } from "../client.js";
import { documentData, idNumber, pagination, pick } from "./common.js";
import { defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";

const movementListQuery = [
  "WarehouseId",
  "DocumentNumberFrom",
  "DocumentNumberTo",
  "IssueDateFrom",
  "IssueDateTo",
  "LastModifiedTimestamp",
  "ExternalId",
  "Top",
  "Skip",
] as const;

export const warehouseTools: ToolDefinition[] = [
  defineReadTool({
    name: "kros_warehouses_list",
    title: "List warehouses",
    description: "Lists warehouses of the company (GET /api/warehouses).",
    endpoint: "GET /api/warehouses",
    inputSchema: {},
    handler: (_args, client) => client.get("/api/warehouses"),
  }),
  defineReadTool({
    name: "kros_catalog_items_list",
    title: "List catalog items",
    description:
      "Lists warehouse catalog items with prices and stock balances (GET /api/catalog-items). Catalog cards are created in KROS, not through this API.",
    endpoint: "GET /api/catalog-items",
    inputSchema: {
      ItemCode: z.string().max(25).optional(),
      Name: z.string().max(255).optional().describe("Full-text search in the catalog item name."),
      OnlyMarkedForEshop: z.boolean().optional(),
      CatalogItemChangedTimestamp: z.string().optional(),
      Top: pagination.Top,
      Skip: pagination.Skip,
    },
    handler: (args, client) =>
      client.get("/api/catalog-items", pick(args, ["ItemCode", "Name", "OnlyMarkedForEshop", "CatalogItemChangedTimestamp", "Top", "Skip"])),
  }),
  defineReadTool({
    name: "kros_receipts_list",
    title: "List warehouse receipts",
    description: "Lists warehouse receipts (GET /api/movements/receipts). Limited to 3 req/s. Filter by ExternalId before retrying a create.",
    endpoint: "GET /api/movements/receipts",
    inputSchema: {
      ...pagination,
      WarehouseId: z.number().int().optional(),
      DocumentNumberFrom: z.string().max(20).optional(),
      DocumentNumberTo: z.string().max(20).optional(),
      IssueDateFrom: z.string().optional(),
      IssueDateTo: z.string().optional(),
      ExternalId: z.string().optional(),
    },
    handler: (args, client) => client.get("/api/movements/receipts", pick(args, movementListQuery)),
  }),
  defineReadTool({
    name: "kros_receipt_get",
    title: "Get warehouse receipt",
    description: "Returns one warehouse receipt by id (GET /api/movements/receipts/{id}). Limited to 3 req/s.",
    endpoint: "GET /api/movements/receipts/{id}",
    inputSchema: { id: idNumber("Receipt movement id.") },
    handler: (args, client) => client.get(`/api/movements/receipts/${pathSegment(String(args.id), "id")}`),
  }),
  defineReadTool({
    name: "kros_issues_list",
    title: "List warehouse issues",
    description: "Lists warehouse issues (GET /api/movements/issues). Limited to 3 req/s. Filter by ExternalId before retrying a create.",
    endpoint: "GET /api/movements/issues",
    inputSchema: {
      ...pagination,
      WarehouseId: z.number().int().optional(),
      DocumentNumberFrom: z.string().max(20).optional(),
      DocumentNumberTo: z.string().max(20).optional(),
      IssueDateFrom: z.string().optional(),
      IssueDateTo: z.string().optional(),
      ExternalId: z.string().optional(),
    },
    handler: (args, client) => client.get("/api/movements/issues", pick(args, movementListQuery)),
  }),
  defineReadTool({
    name: "kros_issue_get",
    title: "Get warehouse issue",
    description: "Returns one warehouse issue by id (GET /api/movements/issues/{id}). Limited to 3 req/s.",
    endpoint: "GET /api/movements/issues/{id}",
    inputSchema: { id: idNumber("Issue movement id.") },
    handler: (args, client) => client.get(`/api/movements/issues/${pathSegment(String(args.id), "id")}`),
  }),
  defineWriteTool({
    name: "kros_receipt_create",
    title: "Create a warehouse receipt",
    description:
      "Creates one warehouse receipt (POST /api/movements/receipts/single). Always creates a new movement; a retry after timeout can receive stock twice. Give each movement a unique externalId. Required: warehouseCode. Limited to 3 req/s.",
    endpoint: "POST /api/movements/receipts/single",
    inputSchema: { data: documentData },
    handler: (args, client) => client.post("/api/movements/receipts/single", { data: args.data }),
  }),
  defineWriteTool({
    name: "kros_issue_create",
    title: "Create a warehouse issue",
    description:
      "Creates one warehouse issue (POST /api/movements/issues/single). Always creates a new movement; a retry after timeout can issue stock twice. Give each movement a unique externalId. Required: warehouseCode. Limited to 3 req/s.",
    endpoint: "POST /api/movements/issues/single",
    inputSchema: { data: documentData },
    handler: (args, client) => client.post("/api/movements/issues/single", { data: args.data }),
  }),
];
