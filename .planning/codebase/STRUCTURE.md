# Codebase Structure

**Analysis Date:** 2026-11-23

## Directory Layout

```text
cfc-housing-portal/
├── src/app/                 # Next.js App Router routes, layouts, and handlers
├── src/components/          # Shared and feature-specific React UI
├── src/config/              # App and RBAC configuration
├── src/domain/              # Entities, policies, workflows, calculations
├── src/hooks/               # Reusable React hooks
├── src/lib/                 # Shared client utilities and providers
├── src/server/              # Server actions, queries, and integrations
├── src/stores/              # Client state stores
├── src/styles/              # Global styles and style assets
├── supabase/migrations/     # Database schema and function changes
├── supabase/tests/          # Database-side tests
├── public/                  # Static assets
├── scripts/                 # Maintenance and project scripts
└── docs/                    # Product and operational documentation
```

## Directory Purposes

**`src/app/`:**
- Purpose: URL routing and Next.js page/layout/API entry points.
- Contains: Public routes (`login`, `faq`, `simulator`, `tracking`, `verify`), auth routes, citizen portal, and staff console.
- Key files: `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/portail-client/layout.tsx`, `src/app/portail-cfc/(console)/layout.tsx`.

**`src/components/`:**
- Purpose: UI composition grouped by shared concern or product feature.
- Contains: `ui/`, `layout/`, `kyc/`, `portail-client/`, `portail-cfc/`, `clients/`, `registers/`, and other feature folders.
- Key files: Use the feature directory matching the route; generic primitives belong in `src/components/ui/`.

**`src/domain/`:**
- Purpose: Business rules and application concepts.
- Contains: `entities/`, `policies/`, `workflows/`, and `calculations/`.
- Key files: `src/domain/policies/permissions.ts`, `src/domain/policies/scope.ts`, `src/domain/workflows/kyc.ts`, `src/domain/workflows/tracking.ts`.

**`src/server/`:**
- Purpose: Server-only application operations and infrastructure adapters.
- Contains: `actions/`, `queries/`, `auth/`, `supabase/`, `storage/`, `notifications/`, `email/`, and test helpers.
- Key files: `src/server/supabase/server.ts`, `src/server/auth/profile.ts`, feature-matched action and query modules.

**`src/config/`:**
- Purpose: Runtime-independent configuration, including role-based navigation and route access.
- Contains: `rbac/` and application configuration.
- Key files: `src/config/rbac/route-access.ts`, `src/config/rbac/sidebar-by-role.ts`.

**`supabase/`:**
- Purpose: Database lifecycle artifacts and local Supabase configuration.
- Contains: `migrations/`, `tests/`, templates, and CLI configuration.
- Key files: Add new imperative SQL changes as migrations in `supabase/migrations/`; database tests go in `supabase/tests/`.

## Key File Locations

**Entry Points:**
- `middleware.ts`: Session refresh and URL access control.
- `src/app/layout.tsx`: Root providers and document shell.
- `src/app/portail-client/layout.tsx`: Citizen portal auth boundary and header.
- `src/app/portail-cfc/(console)/layout.tsx`: Staff console auth boundary and shell.
- `src/app/auth/callback/route.ts`: Auth callback handler.

**Configuration:**
- `next.config.ts`: Next.js configuration.
- `tsconfig.json`: TypeScript options and import alias.
- `eslint.config.mjs`: Lint configuration.
- `src/config/rbac/`: Role and capability route/navigation rules.
- `supabase/config.toml`: Local Supabase configuration.

**Core Logic:**
- `src/server/actions/`: Server-side mutations, grouped by feature.
- `src/server/queries/`: Server-side data queries, grouped by feature/read model.
- `src/domain/`: Reusable business rules and concepts.
- `src/server/supabase/`: Server and middleware database clients.

**Testing:**
- `src/**/*.test.ts` and `src/**/*.test.tsx`: Unit and component tests co-located with source areas.
- `src/server/actions/` and `src/server/queries/`: Feature action/query tests.
- `supabase/tests/`: SQL/database tests.
- `vitest.config.ts`, `vitest.setup.ts`: Vitest configuration and setup.

## Naming Conventions

**Files:**
- Lowercase kebab-case for route components and most modules, e.g. `src/components/layout/portal-header.tsx`.
- Feature modules use descriptive nouns/actions, e.g. `src/server/actions/borrower-requests.ts`.
- Tests append `.test.ts` or `.test.tsx` beside the implementation.

**Directories:**
- Lowercase feature-oriented names, such as `src/server/queries/` and `src/components/portail-client/`.
- Next.js route segments mirror URL paths under `src/app/`; route groups use parentheses, e.g. `(console)`.

## Where to Add New Code

**New Feature:**
- Route/page composition: `src/app/<route>/`.
- Feature UI: `src/components/<feature>/` or colocated route-local private `_components/` for route-specific pieces.
- Server mutation/query: `src/server/actions/` and `src/server/queries/`, respectively.
- Domain rules: `src/domain/entities/`, `src/domain/policies/`, or `src/domain/workflows/` according to purpose.
- Tests: Co-locate `<module>.test.ts` / `.test.tsx`; use `supabase/tests/` for database behavior.

**New Component/Module:**
- Shared primitives: `src/components/ui/`.
- Product-specific components: nearest matching feature directory in `src/components/`.
- Server-only integrations: `src/server/<integration>/`; add `import "server-only"` when secrets or privileged APIs are involved.

**Utilities:**
- Shared browser-safe helpers/providers: `src/lib/`.
- React hooks: `src/hooks/`.
- State stores: `src/stores/`.

## Special Directories

**`src/app/**/_components/`:**
- Purpose: Route-local components hidden from route matching by the underscore convention.
- Generated: No.
- Committed: Yes.

**`public/`:**
- Purpose: Static files served directly by Next.js.
- Generated: No (assets may be produced externally).
- Committed: Yes.

**`.next/` and `node_modules/`:**
- Purpose: Build output and installed dependencies.
- Generated: Yes.
- Committed: No; exclude from source analysis and edits.

---

*Structure analysis: 2026-11-23*
