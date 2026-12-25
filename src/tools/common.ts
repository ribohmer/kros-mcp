import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Query } from "../client.js";
import { KrosConfigError } from "../errors.js";
import type { BinaryPayload } from "../client.js";

export const pagination = {
  Top: z.number().int().min(0).max(100).optional().describe("Pagination: number of records to return. Default and max 100."),
  Skip: z.number().int().min(0).optional().describe("Pagination: number of records to skip. Default 0."),
  LastModifiedTimestamp: z
    .string()
    .min(1)
    .optional()
    .describe('Incremental sync filter. ISO 8601, e.g. "2026-01-15T08:00:00".'),
};

export const idNumber = (desc: string) =>
  z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).transform((v) => String(v)).describe(desc);

export const uuidId = (desc: string) => z.string().uuid().describe(desc);

export function pick(args: Record<string, unknown>, keys: readonly string[]): Query {
  const out: Query = {};
  for (const k of keys) if (args[k] !== undefined) out[k] = args[k] as Query[string];
  return out;
}

export const confirmFlag = z
  .boolean()
  .describe("Must be true to execute this destructive or overwrite action. The call is refused otherwise.");

export const optionalConfirmFlag = z
  .boolean()
  .optional()
  .describe("Must be true when this call would overwrite an existing document (same document number + numbering sequence).");

export function requireConfirm(args: Record<string, unknown>, action: string): void {
  if (args.confirm !== true) {
    throw new KrosConfigError(`Refusing ${action}: pass confirm: true to execute this destructive operation.`);
  }
}

const documentObject = z.record(z.string(), z.unknown());

export const documentData = documentObject.describe(
  "Document payload matching the official KROS OpenAPI schema. Required fields depend on the document type.",
);

export const documentList = z
  .array(documentObject)
  .min(1)
  .max(100)
  .describe("Up to 100 documents. Async 202 Accepted returns a requestId; processing finishes later via webhook.");

export const requestOptions = z
  .object({
    send: z
      .boolean()
      .optional()
      .describe(
        "When true, KROS sends the saved invoice. This is irreversible and requires destructive mode plus confirm: true.",
      ),
  })
  .catchall(z.unknown())
  .optional()
  .describe("Optional request options from the KROS OpenAPI (for example send).");

/** Lowercase and strip `_`/`-` so DocumentNumber, document_number and DOCUMENTNUMBER compare equal. */
export function normalizeKey(key: string): string {
  return key.replace(/[_-]/g, "").toLowerCase();
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function findNormalizedEntry(
  value: unknown,
  canonical: string,
): { key: string; value: unknown } | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const want = normalizeKey(canonical);
  for (const [key, entry] of Object.entries(record)) {
    if (normalizeKey(key) === want) return { key, value: entry };
  }
  return undefined;
}

function documentItems(data: unknown): unknown[] {
  if (data === undefined) return [];
  return Array.isArray(data) ? data : [data];
}

function hasPresentValue(value: unknown): boolean {
  return typeof value === "string" ? value.trim().length > 0 : value !== undefined && value !== null;
}

export function documentsHaveNumber(data: unknown): boolean {
  return documentItems(data).some((item) => {
    const found = findNormalizedEntry(item, "documentNumber");
    return found !== undefined && hasPresentValue(found.value);
  });
}

export function wantsSend(options: unknown): boolean {
  return findNormalizedEntry(options, "send")?.value === true;
}

/**
 * Reject alternate spellings of security-sensitive keys so they cannot skip the
 * confirm gate and still be forwarded to KROS under a name the gate missed.
 */
export function rejectNonCanonicalSecurityKeys(args: Record<string, unknown>): void {
  for (const item of documentItems(args.data)) {
    const record = asRecord(item);
    if (!record) continue;
    for (const key of Object.keys(record)) {
      if (normalizeKey(key) === "documentnumber" && key !== "documentNumber") {
        throw new KrosConfigError(
          `Invalid document key ${JSON.stringify(key)}: use camelCase "documentNumber". Overwrite still requires confirm: true.`,
        );
      }
    }
  }
  const options = asRecord(args.options);
  if (!options) return;
  for (const key of Object.keys(options)) {
    if (normalizeKey(key) === "send" && key !== "send") {
      throw new KrosConfigError(
        `Invalid options key ${JSON.stringify(key)}: use camelCase "send". Sending still requires confirm: true.`,
      );
    }
  }
}

/** Overwrite or send-on-save requires confirm: true before any HTTP call. */
export function requireConfirmIfOverwrite(args: Record<string, unknown>, action: string): void {
  rejectNonCanonicalSecurityKeys(args);
  if (documentsHaveNumber(args.data) || wantsSend(args.options)) {
    requireConfirm(args, action);
  }
}

export const ASYNC_202_NOTE =
  "Returns 202 Accepted with a requestId. Acceptance is not success: wait for the webhook (or poll the document) before treating the write as finished. Duplicate identical POSTs within 120 seconds return 409.";

export function wrapAccepted(result: unknown): unknown {
  if (!result || typeof result !== "object") return result;
  const body = result as Record<string, unknown>;
  if (typeof body.requestId === "string") {
    return {
      ...body,
      async: true,
      note: "KROS accepted the request for asynchronous processing. Use requestId to match the later webhook.",
    };
  }
  return result;
}

export function formatPdfResult(label: string, uri: string, payload: BinaryPayload): CallToolResult {
  const blob = payload.bytes.toString("base64");
  return {
    content: [
      {
        type: "text",
        text: `${label} PDF (${payload.bytes.byteLength} bytes). The file is attached as an embedded application/pdf resource.`,
      },
      {
        type: "resource",
        resource: {
          uri,
          mimeType: "application/pdf",
          blob,
        },
      },
    ],
  };
}

export function formatXmlResult(label: string, uri: string, payload: BinaryPayload): CallToolResult {
  const text = payload.bytes.toString("utf8");
  return {
    content: [
      {
        type: "text",
        text: `${label} Peppol BIS3 XML (${payload.bytes.byteLength} bytes). The XML is attached as an embedded application/xml resource.`,
      },
      {
        type: "resource",
        resource: {
          uri,
          mimeType: "application/xml",
          text,
        },
      },
    ],
  };
}

export function formatAttachmentResult(label: string, uri: string, payload: BinaryPayload): CallToolResult {
  const mime = payload.contentType || "application/octet-stream";
  const isText = mime.startsWith("text/") || mime === "application/xml" || mime === "application/json";
  return {
    content: [
      {
        type: "text",
        text: `${label} (${payload.bytes.byteLength} bytes, ${mime}). The file is attached as an embedded resource.`,
      },
      {
        type: "resource",
        resource: isText
          ? { uri, mimeType: mime, text: payload.bytes.toString("utf8") }
          : { uri, mimeType: mime, blob: payload.bytes.toString("base64") },
      },
    ],
  };
}

export function decodeBase64File(contentBase64: string): Buffer {
  const cleaned = contentBase64.replace(/\s+/g, "");
  if (!cleaned) throw new KrosConfigError("contentBase64 must not be empty.");
  const bytes = Buffer.from(cleaned, "base64");
  if (!bytes.byteLength) throw new KrosConfigError("contentBase64 did not decode to any bytes.");
  return bytes;
}
