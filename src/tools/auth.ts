import { z } from "zod";
import { defineReadTool, defineWriteTool, type ToolDefinition } from "./types.js";

export const authTools: ToolDefinition[] = [
  defineReadTool({
    name: "kros_auth_check",
    title: "Verify API token",
    description:
      "Checks whether the KROS API token is valid and the connection is alive (GET /api/auth/check). One token covers both KROS Fakturácia and KROS Sklad for one company.",
    endpoint: "GET /api/auth/check",
    inputSchema: {},
    handler: async (_args, client) => {
      const result = await client.get("/api/auth/check");
      return result ?? { ok: true };
    },
  }),
  defineWriteTool({
    name: "kros_integration_subscription_poll",
    title: "Poll integration subscription status",
    description:
      "Polls an Integration Consent subscription by its state token (POST /api/integration-subscription/poll). " +
      "Statuses: Pending (keep polling), Approved (response includes per-company access tokens), Denied, Expired. " +
      "Manual-token users do not need this tool. The Approved payload contains secrets; treat the result as confidential.",
    endpoint: "POST /api/integration-subscription/poll",
    inputSchema: {
      state: z.string().min(1).describe("State token issued during the Integration Consent subscription flow."),
    },
    handler: (args, client) => client.post("/api/integration-subscription/poll", { state: args.state }),
  }),
];
