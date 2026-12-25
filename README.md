# KROS MCP

This is an unofficial community MCP connector maintained by [RBH Technology](https://www.rbh.sk) (GitHub `@ribohmer`, MIT license). It is not officially affiliated with KROS.

MCP server for the [KROS OpenAPI](https://developer.kros.sk/) (**KROS Fakturácia + KROS Sklad**), written in TypeScript (Node.js, ESM).

Two transports are supported:

- **Remote HTTPS** (`https://kros-mcp.rbh.sk/mcp`) — stateless Streamable HTTP, zero token storage, Marketplace-ready.
- **Local stdio** — process transport for desktop MCP clients.

**Default mode is read-only.** Write tools register only when writes are enabled (`KROS_ALLOW_WRITE=1` / `true` for stdio, or `X-KROS-Allow-Write: 1` / `true` for remote HTTPS). Destructive tools register only when writes are enabled **and** destructive access is enabled (`KROS_ALLOW_DESTRUCTIVE` or `X-KROS-Allow-Destructive`). Sending an invoice (`kros_invoice_send` or `options.send: true` on create/batch), overwriting a document, replacing an expense and replacing an attachment also require `confirm: true`. Invoice send-on-save also requires destructive mode.

## Slovenčina / Slovak overview

Neoficiálny komunitný MCP server nad KROS API od RBH Technology. Konektor nie je oficiálne prepojený s KROS. Predvolene sú zapnuté len nástroje na čítanie. Zápis a odoslanie faktúry sú opt-in. Token vytvoríte v KROS Fakturácii alebo KROS Sklade: **Nastavenia → API prepojenia**.

## Requirements

- Node.js >= 20

## Install and build

```bash
npm install
npm run build
npm test
npm run smoke   # builds and runs a real stdio handshake (initialize + tools/list)
```

## Obtaining a KROS API token

Official docs: [KROS OpenAPI](https://developer.kros.sk/) and [llms-full.txt](https://developer.kros.sk/ai/llms-full.txt). Spec: [kros-openapi.json](https://developer.kros.sk/ai/kros-openapi.json).

1. Sign in to [KROS Fakturácia](https://fakturacia.kros.sk/) or KROS Sklad.
2. Open company settings **Nastavenia → API prepojenia**.
3. Create a new connection, fill **Názov prepojenia**, optionally set the webhook URL, and save.
4. Copy the generated token. It is shown only once. One token covers both Fakturácia and Sklad for that company.
5. Verify with `GET /api/auth/check` (`kros_auth_check`).

Treat the token as a password. For safe experiments, create test companies in the same **API prepojenia** screen.

## Configuration

| Variable | Required | Description |
|---|---|---|
| `KROS_API_TOKEN` | yes, for API tools | Manual API token from Nastavenia → API prepojenia |
| `KROS_ALLOW_WRITE` | no | Set to `1` or `true` to register write tools. Unset by default. |
| `KROS_ALLOW_DESTRUCTIVE` | no | Set to `1` or `true` to register destructive tools. Also requires `KROS_ALLOW_WRITE`. |
| `KROS_API_BASE_URL` | no | API origin. Default `https://api-economy.kros.sk`. HTTPS only outside tests. |

Credentials are resolved lazily: the server starts and lists tools even without them, and a tool that needs them fails with a clear error when called.

### Local stdio

```bash
npm run build
npm start
```

MCP client config:

```json
{
  "mcpServers": {
    "kros": {
      "command": "node",
      "args": ["/absolute/path/to/kros-mcp/dist/index.js"],
      "env": {
        "KROS_API_TOKEN": "..."
      }
    }
  }
}
```

To enable writes, add `"KROS_ALLOW_WRITE": "1"`. To also enable sending invoices, add `"KROS_ALLOW_DESTRUCTIVE": "1"`.

### Remote HTTPS (Streamable HTTP)

The hosted Marketplace endpoint is `https://kros-mcp.rbh.sk/mcp` (Google Cloud Run). Each request is independent: credentials are read from HTTP headers and are never stored, cached, or logged.

| Header | Required | Description |
|---|---|---|
| `X-KROS-API-Token` | for API tools | Same value as `KROS_API_TOKEN` |
| `X-KROS-Allow-Write` | no | `1` or `true` enables write tools |
| `X-KROS-Allow-Destructive` | no | `1` or `true` together with allow-write enables destructive tools |

`initialize` and `tools/list` succeed without credentials so a client can inspect tools during setup. Authenticated tool calls without headers return a clear missing-credentials error. The API base URL is never taken from request headers.

Run the same server locally:

```bash
npm run build
HOST=0.0.0.0 PORT=8080 npm run start:http
```

`GET /health` returns `{ "status": "ok", "service": "kros-mcp", "version": "0.1.0" }`. `POST /mcp` is the only MCP method; other methods return 405. Request bodies are capped at **16 MiB** (`16777216` bytes) so a 10 MB attachment can be uploaded as base64 (`contentBase64` plus the JSON-RPC envelope). Oversized bodies return HTTP 413. The server counts streamed bytes and closes the request on overflow, including when `Content-Length` is missing or understated.

Marketplace / Grok Bot plugin config lives in `.cursor-plugin/plugin.json` and `mcp.json`.

### Docker / Cloud Run

```bash
docker build -t kros-mcp .
docker run --rm -p 8080:8080 kros-mcp
```

The image runs as a non-root user and starts `dist/http.js` on port 8080.

## Safety

- Leave both allow flags unset on a production company unless you intend to change it.
- `kros_invoice_send` refuses to run unless `confirm` is `true`. The refusal happens before any HTTP request.
- `kros_invoice_create` and `kros_invoices_batch` with `options.send: true` require **both** destructive mode (`KROS_ALLOW_DESTRUCTIVE=1` / `X-KROS-Allow-Destructive: 1`) **and** `confirm: true` before any HTTP request.
- Creating or batching issued documents with a `documentNumber` can overwrite an existing unlocked document (same number + numbering sequence). Those calls also require `confirm: true`. Key detection is case-insensitive and ignores `_`/`-`, and non-camelCase spellings such as `DocumentNumber`, `document_number` or `options.Send` are rejected.
- Binary downloads (PDF, XML, attachments) are capped at 25 MiB so an unexpectedly large response cannot exhaust process memory.
- `kros_expense_update` replaces the whole expense and requires `confirm: true`.
- `kros_attachment_upload` replaces an existing attachment with the same filename and requires `confirm: true`.
- Many writes return **202 Accepted** with a `requestId`. Acceptance is not success; the real result arrives later by webhook.
- Duplicate identical POSTs within 120 seconds return **409 Conflict**.
- Unit tests mock `fetch`. `NODE_ENV=test` refuses live KROS calls. Do not point write or destructive tools at a live production company while developing.

## Authentication and API behaviour

Verified from the official OpenAPI 3.0.4 spec and integrator docs:

- Base URL: `https://api-economy.kros.sk`
- Auth: `Authorization: Bearer <token>`
- Pagination: `Top` (default/max 100), `Skip`, `LastModifiedTimestamp`
- Rate limits: 10 req/s (300/min); `/api/movements/*`, `/api/delivery-notes/*`, `/api/attachments/*` 3 req/s
- Errors handled in `errors.ts`: 401 invalid token, 402 missing/expired API licence, 403 forbidden, 404 not found, 409 duplicate/locked/already sending, 422 expense validation, 429 rate limit

## Tools

Default registration is **32 read-only tools**. Enabling writes adds 19 write tools (**51** total). Enabling writes and destructive access adds `kros_invoice_send` (**52** total). That is one tool per official OpenAPI operation.

### Read (always registered) — 32 tools

| Tool | Endpoint |
|---|---|
| `kros_auth_check` | `GET /api/auth/check` |
| `kros_numbering_sequences_list` | `GET /api/numberingSequences` |
| `kros_tags_list` | `GET /api/tags` |
| `kros_invoices_list` | `GET /api/invoices` |
| `kros_invoice_get` | `GET /api/invoices/{id}` |
| `kros_invoice_pdf` | `GET /api/invoices/{id}/reports/{reportId}` (17/19/101, embedded PDF) |
| `kros_invoice_preview_link` | `GET /api/invoices/{id}/reports/{reportId}/previewLink` |
| `kros_invoice_einvoice_bis3` | `GET /api/invoices/{id}/reports/einvoiceBis3` (embedded XML) |
| `kros_proforma_invoices_list` | `GET /api/proforma-invoices` |
| `kros_proforma_invoice_get` | `GET /api/proforma-invoices/{id}` |
| `kros_proforma_invoice_pdf` | `GET /api/proforma-invoices/{id}/reports/{reportId}` (21/22) |
| `kros_proforma_invoice_preview_link` | `GET /api/proforma-invoices/{id}/reports/{reportId}/previewLink` |
| `kros_received_orders_list` | `GET /api/received-orders` |
| `kros_received_order_get` | `GET /api/received-orders/{id}` |
| `kros_received_order_pdf` | `GET /api/received-orders/{id}/reports/{reportId}` (16/26) |
| `kros_received_order_preview_link` | `GET /api/received-orders/{id}/reports/{reportId}/previewLink` |
| `kros_delivery_notes_list` | `GET /api/delivery-notes` |
| `kros_delivery_note_get` | `GET /api/delivery-notes/{id}` |
| `kros_delivery_note_pdf` | `GET /api/delivery-notes/{id}/reports/{reportId}` |
| `kros_delivery_note_preview_link` | `GET /api/delivery-notes/{id}/reports/{reportId}/previewLink` |
| `kros_expenses_list` | `GET /api/expenses` |
| `kros_expense_get` | `GET /api/expenses/{id}` |
| `kros_payments_list` | `GET /api/payments` |
| `kros_payment_accounts_list` | `GET /api/payments/accounts` |
| `kros_attachments_list` | `GET /api/attachments/{evidence}/{documentId}` |
| `kros_attachment_download` | `GET /api/attachments/{evidence}/{documentId}/{attachmentId}/content` |
| `kros_warehouses_list` | `GET /api/warehouses` |
| `kros_catalog_items_list` | `GET /api/catalog-items` |
| `kros_receipts_list` | `GET /api/movements/receipts` |
| `kros_receipt_get` | `GET /api/movements/receipts/{id}` |
| `kros_issues_list` | `GET /api/movements/issues` |
| `kros_issue_get` | `GET /api/movements/issues/{id}` |

Read tools are annotated `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`.

PDF, Peppol BIS3 XML and binary attachments are returned as a short text summary plus an MCP embedded resource (`type: "resource"`, `mimeType`, base64 `blob` or XML `text`). The base64 payload stays in the resource so it is not stuffed into the model text context.

### Write (`KROS_ALLOW_WRITE=1`) — 19 tools

| Tool | Endpoint |
|---|---|
| `kros_integration_subscription_poll` | `POST /api/integration-subscription/poll` |
| `kros_invoice_create` | `POST /api/invoices` (202 + requestId) |
| `kros_invoices_batch` | `POST /api/invoices/batch` (202 + requestId) |
| `kros_proforma_invoice_create` | `POST /api/proforma-invoices` |
| `kros_proforma_invoices_batch` | `POST /api/proforma-invoices/batch` |
| `kros_received_order_create` | `POST /api/received-orders` |
| `kros_received_orders_batch` | `POST /api/received-orders/batch` |
| `kros_delivery_note_create` | `POST /api/delivery-notes/single` |
| `kros_delivery_notes_batch` | `POST /api/delivery-notes/batch` |
| `kros_expense_create` | `POST /api/expenses` |
| `kros_expenses_batch` | `POST /api/expenses/batch` |
| `kros_expense_update` | `PUT /api/expenses/{id}` (`confirm: true`) |
| `kros_payments_batch` | `POST /api/payments/batch` |
| `kros_payment_account_bank_create` | `POST /api/payments/accounts/bank` |
| `kros_payment_account_cash_create` | `POST /api/payments/accounts/cash` |
| `kros_payment_account_paywall_create` | `POST /api/payments/accounts/paywall` |
| `kros_receipt_create` | `POST /api/movements/receipts/single` |
| `kros_issue_create` | `POST /api/movements/issues/single` |
| `kros_attachment_upload` | `POST /api/attachments/{evidence}/{documentId}` (`confirm: true`, max 10 MB) |

Write tools are annotated `readOnlyHint: false`. Tools that can overwrite an existing document, expense or attachment (`kros_invoice_create`, `kros_invoices_batch`, proforma/order/delivery-note overwrite paths, `kros_expense_update`, `kros_attachment_upload`) set `destructiveHint: true`. Other write tools keep `destructiveHint: false`. Disabled write tools are not registered and do not appear in `tools/list`.

### Destructive (`KROS_ALLOW_WRITE=1` and `KROS_ALLOW_DESTRUCTIVE=1`) — 1 tool

| Tool | Endpoint |
|---|---|
| `kros_invoice_send` | `POST /api/invoices/{id}/send` (`confirm: true`) |

The KROS OpenAPI has no DELETE endpoints. Sending an invoice e-mails the customer and can deliver a Peppol e-invoice; there is no idempotency key. The tool is annotated `destructiveHint: true` and requires `confirm: true`.

## Project layout

```
src/
  index.ts          stdio entrypoint
  http.ts           stateless Streamable HTTP entrypoint
  server.ts         MCP server, tool registration, error mapping
  client.ts         KrosClient, Bearer auth, JSON/binary/multipart
  errors.ts         KrosApiError, KrosConfigError, status hints
  tools/
    types.ts        ToolDefinition, risk tiers, annotations
    registry.ts     tool list + tier gating policy
    common.ts       shared zod fragments, confirm gate, embedded resources
    auth.ts         auth check and subscription poll
    settings.ts     numbering sequences and tags
    invoices.ts     issued invoices, PDF, BIS3, send
    documents.ts    proforma invoices, received orders, delivery notes
    expenses.ts     received documents / expenses
    payments.ts     payments and accounts
    warehouse.ts    warehouses, catalog, receipts, issues
    attachments.ts  list, download, upload
tests/              unit tests (vitest, mocked fetch, in-memory MCP transport)
scripts/            stdio smoke test
```

## Risk tiers

`selectTools()` registers a tool only when its tier is enabled, so disabled tools are invisible in `tools/list` and cannot be called. Destructive tools additionally require writes to be enabled, and every destructive handler refuses the call unless `confirm` is `true`.
