import { defineReadTool, type ToolDefinition } from "./types.js";

export const settingsTools: ToolDefinition[] = [
  defineReadTool({
    name: "kros_numbering_sequences_list",
    title: "List numbering sequences",
    description: "Lists numbering sequences of the company (GET /api/numberingSequences). Use these codes when creating documents.",
    endpoint: "GET /api/numberingSequences",
    inputSchema: {},
    handler: (_args, client) => client.get("/api/numberingSequences"),
  }),
  defineReadTool({
    name: "kros_tags_list",
    title: "List tags",
    description: "Lists all active tags and their categories for the company (GET /api/tags).",
    endpoint: "GET /api/tags",
    inputSchema: {},
    handler: (_args, client) => client.get("/api/tags"),
  }),
];
