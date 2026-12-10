<!-- refreshed: 2026-11-23 -->
# Architecture

**Analysis Date:** 2026-11-23

## System Overview

```text
┌─────────────────────────────────────────────────────────────┐
│                    Next.js App Router                       │
│ `src/app/` routes, layouts, API handlers                     │
├──────────────────┬──────────────────┬───────────────────────┤
│ Public journeys  │ Citizen portal   │ CFC staff console     │
│ `src/app/`       │ `portail-client` │ `portail-cfc/(console)`│
└────────┬─────────┴────────┬─────────┴──────────┬────────────┘
         │                  │                    │
         ▼                  ▼                    ▼
┌─────────────────────────────────────────────────────────────┐
│ Server actions and queries                                  │
│ `src/server/actions/`, `src/server/queries/`                 │
└──────────────────────────┬──────────────────────────────────┘
                           ▼
┌─────────────────────────────────────────────────────────────┐
│ Domain rules and Supabase                                    │
│ `src/domain/`, `src/server/supabase/`, `supabase/`           │
└─────────────────────────────────────────────────────────────┘
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| Route and layout layer | Maps URL segments to pages and applies portal shells | `src/app/` |
| Session/access boundary | Refreshes Supabase session and routes by persisted role/capabilities | `middleware.ts`, `src/server/supabase/middleware.ts`, `src/config/rbac/route-access.ts` |
| Citizen experience | Authenticated borrower dashboard, requests, and profile | `src/app/portail-client/`, `src/components/portail-client/` |
| Staff experience | Role-protected operational console | `src/app/portail-cfc/(console)/`, `src/components/portail-cfc/` |
| Server actions | Authenticated mutations and orchestrated business operations | `src/server/actions/` |
| Server queries | Read models for portal, operational, and administrative views | `src/server/queries/` |
| Domain | Entities, policies, workflows, and calculations independent of UI | `src/domain/` |
| Persistence and migrations | Supabase clients, schema history, database tests | `src/server/supabase/`, `supabase/migrations/`, `supabase/tests/` |

## Pattern Overview

**Overall:** Server-rendered Next.js application with feature-oriented route/component code, server-side data access, and a distinct domain layer.

**Key Characteristics:**
- Route segments own page composition; portal layouts enforce a second server-side role check and provide `AuthProvider` context.
- Mutations are exposed as Next.js Server Actions under `src/server/actions/`; reusable read paths are grouped under `src/server/queries/`.
- Supabase is the persistence and identity boundary. Request-scoped clients use cookies; a lazily created service-role client is isolated to server-only code.
- Sensitive workflow decisions can be enforced atomically in database functions. `src/server/actions/dossiers.ts` explicitly delegates transitions and audit effects to database functions rather than updating dossier state directly.

## Layers

**Routing and presentation:**
- Purpose: Render public, citizen, and staff routes.
- Location: `src/app/`, `src/components/`
- Contains: App Router pages/layouts, route-local components, shared UI components.
- Depends on: Server queries/actions, domain types, shared hooks and stores.
- Used by: Browser requests through Next.js.

**Application/server:**
- Purpose: Resolve authenticated requests and coordinate persistence, notifications, email, and storage.
- Location: `src/server/actions/`, `src/server/queries/`, `src/server/auth/`, `src/server/notifications/`, `src/server/storage/`
- Contains: Server Actions, query functions, service adapters, auth/profile lookups.
- Depends on: Domain policies/entities, Supabase clients, external service packages.
- Used by: Server Components and client forms invoking Server Actions.

**Domain:**
- Purpose: Encode business concepts and rules without route rendering.
- Location: `src/domain/entities/`, `src/domain/policies/`, `src/domain/workflows/`, `src/domain/calculations/`
- Contains: Entity mapping/types, role and scope checks, KYC/tracking workflows, savings calculations.
- Depends on: Primarily TypeScript types and pure functions.
- Used by: Server actions/queries and tests.

**Infrastructure:**
- Purpose: Provide database schema and integration boundaries.
- Location: `src/server/supabase/`, `src/lib/supabase/`, `supabase/`
- Contains: Supabase browser/server/admin/middleware clients, SQL migrations and database tests.
- Depends on: Supabase SDK and environment configuration.
- Used by: Middleware and server-side application services.

## Data Flow

### Authenticated portal request

1. `middleware.ts` calls `refreshSession` before making route decisions.
2. `src/server/supabase/middleware.ts` verifies the user with `auth.getUser()` and refreshes cookies.
3. `src/server/auth/landing.ts` and `src/config/rbac/route-access.ts` resolve the role and permitted staff route.
4. Portal layouts (`src/app/portail-client/layout.tsx`, `src/app/portail-cfc/(console)/layout.tsx`) load a server profile and provide it to `AuthProvider`.
5. The route's page composes components with server query results.

### Server mutation

1. A UI form/control invokes a Server Action in `src/server/actions/`.
2. The action checks the server profile and may check domain permission/scope policies in `src/domain/policies/`.
3. It uses `createServerSupabaseClient()` from `src/server/supabase/server.ts` for request-scoped authenticated access.
4. The action returns a typed success/error result; business events may be dispatched through `src/server/notifications/notify.ts`.

**State Management:** Server data is retrieved from Supabase through server queries/actions. `src/lib/auth-context.tsx` distributes the initial profile to client UI; `src/stores/` and `src/hooks/` hold client-side state/utilities. Database state remains authoritative for persisted workflows.

## Key Abstractions

**Server Supabase clients:** Request clients are created in `src/server/supabase/server.ts` and `src/lib/supabase/server.ts`; middleware has a cookie-refresh-specific client in `src/server/supabase/middleware.ts`. Use the request-scoped client for user operations. `src/server/supabase/admin.ts` is marked `server-only` and uses a module singleton with the service-role key.

**Role and capability policies:** Keep route access in `src/config/rbac/route-access.ts` and reusable business authorization in `src/domain/policies/permissions.ts`, `src/domain/policies/capabilities.ts`, and `src/domain/policies/scope.ts`. UI visibility is not the authorization boundary.

**Workflow domain functions:** Model workflow transitions and decisions in `src/domain/workflows/` or `src/domain/policies/`; keep route rendering out of these modules. Database functions own transitions that require atomic state change and audit effects.

## Entry Points

**Next.js application:**
- Location: `src/app/layout.tsx`, `src/app/page.tsx`
- Triggers: HTTP requests.
- Responsibilities: Root document/providers and route composition; root requests redirect to login (with middleware applying role landing behavior).

**Middleware:**
- Location: `middleware.ts`
- Triggers: Matched incoming requests, excluding static assets.
- Responsibilities: Refresh identity session, portal redirects, and staff route authorization.

**Auth callbacks and API handlers:**
- Location: `src/app/auth/callback/route.ts`, `src/app/auth/confirm/route.ts`, `src/app/api/events/dispatch/route.ts`
- Triggers: Supabase auth redirects and HTTP API requests.
- Responsibilities: Complete auth flows and accept event dispatch requests.

## Architectural Constraints

- **Threading:** Next.js server runtime is request/event driven; no application worker-thread architecture is evident.
- **Global state:** `src/server/supabase/admin.ts` lazily caches one admin Supabase client at module scope; avoid caching user-scoped request data there.
- **Circular imports:** No circular dependency chain was established in this mapping.
- **Server/client boundary:** Modules using service-role credentials must remain server-only (`src/server/supabase/admin.ts`). Do not import them into client components.
- **Authorization:** Validate permissions on the server and in database policies/functions; client-side route or control visibility is only presentation.

## Anti-Patterns

### Client-only authorization

**What happens:** A route/action trusts hidden UI controls or a client-provided role.
**Why it's wrong:** Users can invoke routes/actions directly and bypass presentation checks.
**Do this instead:** Derive the profile server-side (`src/server/auth/profile.ts`), enforce route checks in `middleware.ts`/layouts, and apply domain/database policies.

### Directly writing workflow-owned dossier state

**What happens:** An action updates dossier transition fields without the database workflow boundary.
**Why it's wrong:** State transition, side effects, and audit records can diverge.
**Do this instead:** Follow the atomic database function pattern documented and used by `src/server/actions/dossiers.ts`.

---

*Architecture analysis: 2026-11-23*
