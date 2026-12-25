# Connecting CoreDesk to other apps

[Owner workflow](manual/index.html#integrations) · [Rollout](STAGING.md) · [Contracts](../apps/starter/src/lib/integrations/catalog.ts) · [Tests](../tests/integration/integrations.test.ts)

## Access and scope

Apply [0055](../packages/db/drizzle/0055_integrations.sql) and [0056](../packages/db/drizzle/0056_coredesk_ai.sql) before deploying the starter. No connections or credentials are created by migration. An organization owner connects each app explicitly under **Settings → Integrations**. Grants cover the business, not one branch. The active business and owner membership are checked on the server. App names must be distinct among enabled connections in the business. To replace a key or change permissions, create a replacement under a new name, switch consumers and revoke the old grant. Avoid overlap for duplicate-sensitive deliveries. Revocation stops new calls and queued sends, not a request already in flight or records a recipient already has.

## Event API

Choose **Event API**, select only necessary event types, and copy the key once. The server stores its SHA-256 digest. Keep the key in the consuming server’s secret store, not in a URL or a browser.

```sh
curl -fsS -H "Authorization: Bearer $COREDESK_EVENT_KEY" "$COREDESK_URL/api/integrations/events?after=0"
```

A successful response is shaped like this (illustrative identifiers):

```json
{
  "events": [
    {
      "id": "<event UUID>",
      "type": "sale.completed",
      "occurredAt": "2026-12-26T07:00:00.000Z",
      "recordId": "<sale UUID>",
      "data": { "totalCents": 1300, "currency": "PHP" }
    }
  ],
  "after": 17,
  "hasMore": false
}
```

Process up to 50 entries per call. Save the returned cursor **per connection** only after processing succeeds. Continue with that cursor while hasMore is true, then poll periodically. Deduplicate by event ID. Only selected events committed through the outbox after enrollment are queued. No historical import. When a source is disabled it is filtered out; a cursor advanced beyond those events will not replay them. Invalid key: 401. No enabled sources: 403. Invalid cursor: 400. The [projection](../apps/starter/src/lib/integrations/api.ts) excludes raw payloads, actors, contact details and notes. Record IDs may be null. Event coverage follows the explicit catalog, not every table change or every module.

## Online store → Sales

Use a **separate Online store key**. Send an existing customer ID from this business and a unique, stable order number per connection (1–100 letters, digits, dots, hyphens, underscores or colons). The issuing owner must still be an owner. The [order schema](../packages/orders/src/definitions.ts) validates data, monetary strings and dates.

```sh
curl -fsS "$COREDESK_URL/api/integrations/orders" \
  -H "Authorization: Bearer $COREDESK_STORE_KEY" \
  -H 'Content-Type: application/json' -H 'Idempotency-Key: storefront-1042' \
  --data '{"customerId":"<customer UUID>","orderDate":"2026-12-26","currency":"PHP","lines":[{"description":"Coffee beans","quantity":"2","unitPrice":"450.00"}]}'
```

The 128 KiB limit applies to the request body. A new draft returns 201 with orderId and replayed=false. A repeated order number returns the original ID and replayed=true (200), never an edit, even if the draft was later deleted. Do not reuse a number for another order. On an uncertain response, retry with the same key and order number. Cross-business references fail. Review customer, lines, pricing and warehouse in Sales; no stock, payment, confirmation or fulfillment is posted by this endpoint.

## Approved destinations

Configure **COREDESK_INTEGRATIONS** as a JSON array in the server's secret manager. Do not use a public variable, browser form or committed file. Use the exact business UUID shown under **Directory → Set up**. Each entry has orgId, kind and id (a stable, non-secret destination label). Never repoint an existing alias to a different recipient: use a new alias and grant. Keep staging credentials separate. Example shape with placeholders only:

```json
[
  {
    "orgId": "<business UUID>",
    "kind": "webhook",
    "id": "Order desk",
    "url": "https://receiver.example.com/coredesk",
    "secret": "<independent random signing secret, 32+ characters>"
  }
]
```

| kind     | Additional fields and setup                                                                                                                                           | Behavior                                                                                                                |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| webhook  | Approved public HTTPS url and secret. Do not use internal addresses.                                                                                                  | Signed JSON for selected events.                                                                                        |
| email    | to; deployment also needs RESEND_API_KEY and EMAIL_FROM ([Resend](https://resend.com/docs/api-reference/emails/send-email)).                                          | Event name, timestamp and event ID only.                                                                                |
| slack    | url from a [Slack incoming webhook](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/) on hooks.slack.com.                                   | Same minimal notification to the chosen channel.                                                                        |
| calendar | clientId, clientSecret, refreshToken, calendarId for the approved [Google calendar](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert). | Owner selects a future confirmed appointment; sends service name, time range and stable event ID, not customer details. |
| contacts | clientId, clientSecret, refreshToken for [Google People](https://developers.google.com/people/api/rest/v1/people/createContact).                                      | Owner selects one CRM customer and sends name, email and phone.                                                         |
| stripe   | key: restricted Stripe key with [PaymentIntents list](https://docs.stripe.com/api/payment_intents/list) read access.                                                  | Latest 20, minor units and live/test status. No charging, refunding or automatic invoice posting.                       |

Obtain [Google offline consent](https://developers.google.com/identity/protocols/oauth2/web-server) for the correct business account, granting calendar.events or contacts as required. The owner initiates a one-way copy, not ongoing synchronization. For an ambiguous Google result, check the actual destination; CoreDesk blocks another attempt through that app to avoid duplication. An explicit rejection allows a corrected retry. Remove credentials at the provider too when retiring access. Invalid configuration fails closed; duplicate aliases within a business and provider are unavailable. Re-deploy after changing server configuration.

## Outbound delivery and recovery

The [queue trigger](../packages/db/drizzle/0055_integrations.sql) attaches event IDs to subscribed apps in the business transaction. No HTTP request runs in that transaction. After relevant actions and during the authenticated daily job, workers claim up to 12 due notices per batch. A 5-minute lease protects concurrent delivery. Automatic retry intervals are lower bounds, not a promise of minute-by-minute dispatch: jobs run only when invoked. For higher volumes schedule more frequent authenticated calls. Check **Activity** for failed sends after six attempts; verify the destination before retrying. A successful HTTP response is acceptance, not a business settlement. Redirects are not followed. Log entries omit credentials, request data and response bodies.

A webhook receives the exact event object described above, not a page of events. Verify X-CoreDesk-Signature as the literal prefix `sha256=` plus lowercase HMAC-SHA256 hex over X-CoreDesk-Timestamp (Unix seconds), a period and the raw request bytes, using the configured secret. Compare in constant time, reject stale timestamps and deduplicate the event ID (also the Idempotency-Key header). Return a 2xx within five seconds after durable acceptance. Delivery is at least once; order is not guaranteed.

## CoreDesk AI

[Owner and staff workflow](manual/index.html#coredesk-ai) · [Design](design/specs/2026-12-26-coredesk-ai-design.md) · [Tests](../tests/integration/coredesk-ai.test.ts)

1. Apply migrations through [0056](../packages/db/drizzle/0056_coredesk_ai.sql). Keep `COREDESK_AI_PROVIDERS=[]` unless the business opts in. The other integrations do not enable AI.
2. Get the business ID from **Settings → Integrations → CoreDesk AI**. Put the business's API key in the server secret manager, never in a public environment variable, browser, source file or chat. Example value for `COREDESK_AI_PROVIDERS` (replace placeholders, including the illustrative allowance):

   ```json
   [
     {
       "orgId": "BUSINESS_UUID",
       "id": "office",
       "kind": "openai",
       "model": "MODEL_ID",
       "apiKey": "SECRET",
       "cents": 5
     }
   ]
   ```

3. Use a unique alias per business. Select a text model compatible with [OpenAI Responses](https://platform.openai.com/docs/api-reference/responses/create) or [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create) (`kind: "anthropic"`). The adapters use fixed HTTPS endpoints, no redirects or tools, an 18-second timeout, at most 800 output tokens, and `store: false` for Responses. Configure the provider account's own spend and retention controls; review its terms before submitting business data. Never assume that the provider deletes requests immediately.
4. Set `cents` to a conservative per-attempt allowance in US cents. This is not token pricing or an invoice ceiling. The owner selects a monthly allocation and request limit. PostgreSQL reserves both before network I/O, including failed or interrupted requests. No automatic retry. A crash after reservation can leave an attempt pending. Both limits reset at UTC month boundaries. Changing provider, alias, model or allowance requires the owner to save again; rotating only the key does not.
5. Restart the server with the secret, then have the owner select roles, modules and limits. Verify with a synthetic question on a disposable business, inspect the source figures and usage, then verify a denied role and disable. Removing the configured provider stops new requests. Already submitted requests may finish.

### Data and scheduled work

Interactive requests include the typed question (800 characters maximum), fixed instructions, period and numeric metrics. Source links are generated inside CoreDesk. No record names, file bodies, user IDs or addresses are automatically included. What someone types is shared. Interactive prompts and responses are not stored in the AI ledger. It records actor ID, organization, provider reference, modules, mode, time, status, allowance and reported token count. The existing task workflow persists a draft only after review and confirmation.

The authenticated [daily worker](../apps/starter/src/app/api/cron/daily/route.ts) also processes opt-in briefs, at most one attempt per business per UTC day. Daily uses the approved sources over seven days; stock-only sends only Inventory and skips when both shortage counts are zero. Scheduled text is stored with its usage row, unlike interactive answers. Only the scheduling owner can view the latest successful brief under the same settings revision while its modules are available. Re-saving changes the revision and assigns future briefs to the saving owner. Disable AI to stop future work. Allow sufficient worker runtime for batches of three; a subsequent cron invocation skips already reserved briefs.
