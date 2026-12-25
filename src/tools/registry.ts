import type { ToolDefinition, RiskTier } from "./types.js";
import { authTools } from "./auth.js";
import { settingsTools } from "./settings.js";
import { invoiceTools } from "./invoices.js";
import { documentTools } from "./documents.js";
import { expenseTools } from "./expenses.js";
import { paymentTools } from "./payments.js";
import { warehouseTools } from "./warehouse.js";
import { attachmentTools } from "./attachments.js";

/** Every tool the server knows about, regardless of policy. One tool per OpenAPI operation (52). */
export const ALL_TOOLS: readonly ToolDefinition[] = [
  ...authTools,
  ...settingsTools,
  ...invoiceTools,
  ...documentTools,
  ...expenseTools,
  ...paymentTools,
  ...warehouseTools,
  ...attachmentTools,
];

export interface ToolPolicy {
  /** Register write tools. Env: KROS_ALLOW_WRITE=1 or true. */
  allowWrite: boolean;
  /** Register destructive tools. Env: KROS_ALLOW_DESTRUCTIVE=1 or true. Also requires allowWrite. */
  allowDestructive: boolean;
}

const truthy = (v: string | undefined) => v !== undefined && ["1", "true", "yes", "on"].includes(v.trim().toLowerCase());

export function policyFromEnv(env: Record<string, string | undefined> = process.env): ToolPolicy {
  return {
    allowWrite: truthy(env.KROS_ALLOW_WRITE),
    allowDestructive: truthy(env.KROS_ALLOW_DESTRUCTIVE),
  };
}

export const READ_ONLY_POLICY: ToolPolicy = { allowWrite: false, allowDestructive: false };

/**
 * Gating happens at registration time: a tool whose tier is not enabled is never registered,
 * so it does not appear in tools/list and cannot be called.
 * Destructive tools additionally require writes to be enabled.
 */
export function isToolAllowed(tool: Pick<ToolDefinition, "risk">, policy: ToolPolicy): boolean {
  const tier: RiskTier = tool.risk;
  if (tier === "read") return true;
  if (tier === "write") return policy.allowWrite;
  return policy.allowWrite && policy.allowDestructive;
}

export function selectTools(policy: ToolPolicy, tools: readonly ToolDefinition[] = ALL_TOOLS): ToolDefinition[] {
  const seen = new Set<string>();
  for (const t of tools) {
    if (seen.has(t.name)) throw new Error(`Duplicate tool name: ${t.name}`);
    seen.add(t.name);
  }
  return tools.filter((t) => isToolAllowed(t, policy));
}
