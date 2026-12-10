# External Integrations

**Analysis Date:** 2026-11-23

## APIs & External Services

**Geocoding / address search:**
- OpenStreetMap Nominatim - server-side address suggestions; `src/server/address/nominatim.ts` queries its public search endpoint, caches for ten minutes, and serializes requests with a minimum 1.1 second interval.
  - SDK/Client: native `fetch`; no SDK.
  - Auth: no API key; configurable `NOMINATIM_USER_AGENT` identifies the application.

**Email delivery:**
- Resend - transactional email provider via `src/server/email/provider.ts`.
  - SDK/Client: native `fetch` to Resend's email API; no Resend SDK.
  - Auth: server-only `RESEND_API_KEY`; sender configured with `EMAIL_FROM`.
- SMTP - alternative transactional provider implemented with Node `net` and `tls` in `src/server/email/provider.ts`.
  - SDK/Client: in-repository SMTP session implementation.
  - Auth: `SMTP_HOST`, optional `SMTP_PORT`, `SMTP_USER`/`SMTP_USERNAME`, `SMTP_PASSWORD`; `SMTP_TLS_REJECT_UNAUTHORIZED` controls certificate verification.
  - Provider selection is environment-driven in `src/server/env.ts`; no mail provider is permitted and email work is recorded as skipped. Supabase Auth uses its own configured SMTP relay in deployed environments.

## Data Storage

**Databases:**
- PostgreSQL 15 via Supabase - application state, reference catalogues, access policies, SQL functions, and migrations (`supabase/config.toml`, `supabase/migrations/`).
  - Connection: `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`; local/system scripts also use `SUPABASE_URL` and target-specific variables.
  - Client: `@supabase/supabase-js` and `@supabase/ssr`; browser client in `src/lib/supabase/client.ts`, cookie-aware server client in `src/server/supabase/server.ts`, privileged server-only client in `src/server/supabase/admin.ts`.

**File Storage:**
- Supabase Storage - private document and support-attachment buckets; Supabase local file-size limit is 20 MiB (`supabase/config.toml`).
  - Access uses Supabase clients and Storage policies/migrations.

**Caching:**
- In-process `Map` cache for Nominatim search results (`src/server/address/nominatim.ts`); no external cache service detected.

## Authentication & Identity

**Auth Provider:**
- Supabase Auth - email/password, confirmation, recovery, and session refresh.
  - Implementation: `@supabase/ssr` clients; middleware refresh in `src/server/supabase/middleware.ts` and root `middleware.ts`; Supabase Auth configuration and HTML templates in `supabase/config.toml` and `supabase/templates/`.
  - Public app configuration: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`; `SUPABASE_SERVICE_ROLE_KEY` is restricted to server code and scripts.

## Monitoring & Observability

**Error Tracking:**
- Not detected (no external error tracking SDK or service configuration found).

**Logs:**
- Server and operational scripts use application/Node logging; email delivery outcomes are retained by the app's email workflow. No external log aggregation service detected.

## CI/CD & Deployment

**Hosting:**
- Vercel for Next.js production hosting (`README.md`, `docs/release/2026-11-20-vercel-environment-handoff.md`).
- Supabase remote projects for managed backend environments.

**CI Pipeline:**
- No repository CI workflow detected in `.github/`.
- Release/system commands are implemented in `scripts/system.mjs`; npm scripts define build, lint, typecheck, test, system, and smoke operations in `package.json`.

## Environment Configuration

**Required env vars:**
- App runtime: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`; production also needs `SUPABASE_SERVICE_ROLE_KEY` for privileged server workflows and `NEXT_PUBLIC_SITE_URL` for reliable public links.
- Optional email: `RESEND_API_KEY` or SMTP configuration (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`/`SMTP_USERNAME`, `SMTP_PASSWORD`); `EMAIL_FROM` sets sender identity.
- Optional Nominatim identification: `NOMINATIM_USER_AGENT`.
- System scripts use target-scoped `SUPABASE_STAGING_*` and `SUPABASE_PRODUCTION_*` variables as documented in `.env.example`; exact runtime values must remain outside documentation.

**Secrets location:**
- Local secrets are supplied through ignored `.env.local`; hosted secrets are configured as environment variables in Vercel and target project secrets for Supabase CLI operations. `.env.example` lists names only.

## Webhooks & Callbacks

**Incoming:**
- Supabase Auth redirects include `/auth/callback` and `/login/reset-password` (local URLs are listed in `supabase/config.toml`). No inbound third-party webhook endpoint detected in the inspected integration configuration.

**Outgoing:**
- Email provider sends transactional email through Resend HTTP API or SMTP.
- Nominatim address search is an outbound server-side HTTP request.
- Supabase clients call the configured Supabase REST/Auth/Storage/Realtime services.

---

*Integration audit: 2026-11-23*
