# Architecture

```
            Dev A — Experience                         Dev B — Engine
  ┌──────────────────────────────┐           ┌────────────────────────────────────────┐
  │ apps/web  (Next.js, en/ar)   │           │ apps/api  (Fastify)                     │
  │  features/showcase           │   HTTP    │  http/route.ts  ← contract registry     │
  │  features/explorer   ────────┼──────────►│  domain/lead-service (orchestration)    │
  │  features/calculator         │  typed    │  domain/routing, metrics, events        │
  │  features/chat-widget        │  client   │  store/  (Memory | Postgres)            │
  │  features/marketing          │           │  scheduler/ (jobs: Memory | Postgres)   │
  │ packages/ui   packages/3d    │           │      │        │          │              │
  └──────────────────────────────┘           │ qualifier  messaging     crm     db     │
                                             │ (LLM port) (Channel port)(CRM port)     │
  ┌──────────────────────────────┐   HTTP    │                                          │
  │ apps/dashboard (Dev B)       ├──────────►│                                          │
  └──────────────────────────────┘           └────────────────────────────────────────┘
                     ▲                                       ▲
                     └──────── packages/contracts (JOINT) ───┘
                        Zod schemas · endpoint registry · events · OpenAPI
```

## Coupling rules (enforced by `scripts/check-boundaries.mjs` in CI)

| Workspace | May depend on |
|---|---|
| `contracts` | nothing (zod only) |
| `ui` | nothing |
| `3d` | contracts |
| `web` | contracts, ui, 3d |
| `qualifier`, `messaging`, `crm`, `db` | contracts |
| `api` | contracts, qualifier, messaging, crm, db |
| `dashboard` | contracts, ui |

- Front ends never import engine packages; they use `@gsc/contracts/client` over HTTP.
- Engine packages never import each other; `apps/api/src/server.ts` (`buildDeps`) is the only composition root.
- Every external system is a port with a mock: `LlmProvider`, `MessagingChannel`, `CrmAdapter`, `Store`, `FollowUpScheduler`.

## Request flow: widget lead → instant reply

1. Widget `POST /leads` (consent required by the contract).
2. `lead-service.createLead` creates lead + conversation, builds greeting + first question **synchronously** → `firstResponseMs`.
3. CRM upsert, follow-up sequence scheduled, `lead.created` emitted.
4. Each buyer turn: `POST /conversations/:id/messages` → qualifier → score → on qualify: stage `qualified`, routing assigns salesperson, `lead.qualified` emitted.
5. Dashboard reads `GET /leads` and `GET /metrics/funnel`.

## API conventions (apps/api)

- **Errors**: every non-2xx body is the contract's `ApiError`: `{ error, details? }`. 400 = validation (`details` = Zod issues) or malformed JSON, 404 = unknown resource/route, 409 = illegal stage move, 413 = body > 256 KB, 500 = `{ error: 'Internal server error', details: { requestId } }` (internals are only in the log).
- **Request ids**: each response carries `x-request-id` (an incoming sane value is reused, otherwise a UUID). It is on every log line for that request.
- **Logging**: one JSON line per request (method, url, status, ms). Request/response bodies are never logged (PII). `LOG_LEVEL` controls verbosity.
- **Staff auth**: endpoints marked `auth: 'staff'` in the contract registry (leads, funnel, notes, viewings, agent replies, `/events/stream`) need `Authorization: Bearer <STAFF_API_TOKEN>` when the token is set (required in production). Widget endpoints stay public.
- **CORS**: `CORS_ORIGINS` allow-list (methods GET/POST/PATCH). Unset = open in development, closed in production.
- **Config**: env is validated once at startup (`apps/api/src/config.ts`); a bad value fails fast with a readable message.
- **Stores**: `DATA_DRIVER=memory|postgres`. Both implementations pass the same contract suite (`apps/api/src/store/store.contract.ts`).
- **Side integrations never lose a lead**: CRM sync is fire-and-forget and scheduler errors are logged, not thrown.

## Conversation engine (Phase 2)

- **Channels**: the widget (`POST /conversations/:id/messages`) and WhatsApp (`POST /webhooks/whatsapp`) run the same turn logic (`lead-service.processTurn`). WhatsApp: phone (E.164) → existing lead or a new `source: whatsapp` lead → qualifier → replies sent back through `MessagingChannel`. A buyer who first used the widget with a phone number continues the same conversation on WhatsApp.
- **WhatsApp details**: duplicates (Meta re-deliveries) ignored; >3 quick replies become a list message; replies that fail to send are retried by the scheduler; `X-Hub-Signature-256` checked when `WHATSAPP_APP_SECRET` is set.
- **LLM**: `LlmProvider` = `MockLlm` (rules, default) or `OpenAiLlm` (strict JSON schema). Quick replies never call the LLM; failures fall back to the rules.
- **Follow-ups** (ADR 0002): `JobScheduler` over a `jobs` table (Postgres) or memory. Reminders 1h/24h/72h after the buyer's last message, cancelled by any reply, qualification, handoff or opt-out, deferred out of quiet hours. Inside WhatsApp's 24h window a reminder is free text with the next question's buttons; outside it an approved template (`follow_up_1..3`).
- **Routing**: available → speaks the lead's language → handles the unit type → fewest active leads → id. Sticky once assigned; nobody available = unassigned (visible to the manager).

## Sales view (Phase 3)

- **Dashboard** (`apps/dashboard`, Next.js App Router): server components fetch through the typed contract client with the staff token; mutations are server actions; the browser never sees the token. Sign-in is one team password (`DASHBOARD_PASSWORD`) → signed, expiring cookie checked in middleware.
- **Live updates**: every successful store write is published on an in-process `LiveFeed` (`observeStore` wraps the store, so widget, WhatsApp, scheduler and dashboard writes are all covered). `GET /events/stream` (SSE, staff only) sends thin events (`{type, id, at}`); the dashboard proxies it at `/api/stream` and re-renders the current page. Falls back to polling while disconnected. One API instance is assumed; several would need Postgres LISTEN/NOTIFY behind `LiveFeed`.
- **Human takeover**: `POST /conversations/:id/agent-messages` sets the conversation to `human` (bot quiet, follow-ups cancelled), assigns the lead to the writer if unowned, and delivers over WhatsApp when the buyer is there (409 outside the 24h window or after opt-out) or into the widget conversation. `PATCH /conversations/:id` hands back to the bot (nurture resumes if still useful) or closes.
- **Site visits**: `PATCH /viewings/:id` moves the lead: done → `viewed`; last booked visit no-show / cancelled → back to `qualified`; re-booked → `viewing_booked`.
- **Agent view**: "Viewing as" (a cookie) filters leads (`GET /leads?assignedToId=`) and visits (`GET /viewings?salespersonId=`) and is the author of replies and notes. It is a convenience, not per-agent security: everyone signs in with the team password.

## Deployment (Phase 4)

- **Hosts**: API on Render (free web service, `render.yaml`, Singapore), website and dashboard on Vercel (two projects from one repo), Postgres on Supabase (session pooler). Step by step: [deploy.md](deploy.md).
- **Environment separation**: `.env` is local-only and defaults to mocks; production values live in the host dashboards. Production refuses unsafe configs at boot: no `STAFF_API_TOKEN`, or WhatsApp without `WHATSAPP_APP_SECRET` / `WHATSAPP_VERIFY_TOKEN`. A hosted dashboard without `DASHBOARD_PASSWORD` locks itself.
- **Database exposure**: every table has row-level security on (migration `0003`), so Supabase's public Data API returns nothing; the API connects as the owner and bypasses it.
- **Live feed on serverless**: the dashboard's SSE proxy ends each stream after ~55s (under Vercel's 60s cap); the browser reconnects and refreshes once, and hidden tabs disconnect.
- **Checks**: `pnpm e2e` (Playwright, CI job `e2e`) runs the demo on the mock stack; `pnpm smoke` checks a live deployment and is itself run in CI against the local stack.
