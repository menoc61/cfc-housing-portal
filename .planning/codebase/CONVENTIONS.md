# Coding Conventions

**Analysis Date:** 2026-11-23

## Naming Patterns

**Files:**
- Use lowercase kebab-case for implementation files, with `.ts` for domain/server logic and `.tsx` for React components (examples: `src/components/data-table/data-table.tsx`, `src/server/actions/admin-workflow.ts`).
- Put tests next to the code they cover and use `.test.ts` or `.test.tsx` (for example `src/server/actions/admin-workflow.test.ts`).

**Functions:**
- Use camelCase for functions and action names; server actions usually end in `Action` (`saveWorkflowProcessAction` in `src/server/actions/admin-workflow.ts`).
- Use descriptive predicate names such as `hasCapability` and `isStaffRole` (`src/domain/policies/permissions.ts`).

**Variables:**
- Use camelCase for local values and UPPER_SNAKE_CASE for module-level fixtures/constants (`COLUMNS`, `ROWS` in `src/components/data-table/data-table.test.tsx`).

**Types:**
- Use PascalCase for types and interfaces; use `type` imports when importing types only (`DataColumn`, `Row` in `src/components/data-table/data-table.test.tsx`).

## Code Style

**Formatting:**
- No dedicated Prettier configuration was detected. Follow the repository's TypeScript formatting: double quotes, semicolons, trailing commas in multiline structures, and two-space indentation.
- Keep UI and user-facing copy primarily in French, consistent with existing portal screens and tests.

**Linting:**
- ESLint 9 with `eslint.config.mjs`, extending `next/core-web-vitals` and `next/typescript`.
- Preserve the enforced dependency seams: `src/domain/**` must remain framework/data/UI independent; `src/components/**` must not import Supabase clients or server modules directly (except `src/server/actions/**`).
- Run `npm run lint` for the full lint check.

## Import Organization

**Order:**
1. External packages and framework imports.
2. Blank line, then `@/` project alias imports.
3. Relative imports for neighboring modules.

**Path Aliases:**
- `@/*` maps to `src/*` (configured in `tsconfig.json` and `vitest.config.ts`). Prefer this alias for cross-layer imports.
- Use relative imports for tightly local domain modules (for example `src/domain/policies/scope.ts`).

## Error Handling

**Patterns:**
- Validate action inputs before invoking persistence and return explicit result objects such as `{ ok: false }` / `{ ok: true }` (`src/server/actions/admin-workflow.ts`).
- Handle Supabase errors at the server/action boundary; keep domain policy functions deterministic and free of IO (`src/domain/policies/document-workflow.ts`).
- Client components report recoverable action failures through shared feedback helpers such as `reportError` (`src/components/layout/user-menu.tsx`).

## Logging

**Framework:** `console` and shared action feedback helpers; no dedicated logging framework detected.

**Patterns:**
- Keep user-facing errors in action results/toasts and avoid logging credentials or sensitive payloads.

## Comments

**When to Comment:**
- Explain non-obvious constraints or the reason behind a behavior; examples in `src/components/data-table/data-table.test.tsx` clarify why fixture order matters.

**JSDoc/TSDoc:**
- No universal JSDoc convention detected; rely on descriptive types and focused comments.

## Function Design

**Size:** Keep helpers focused; move reusable business rules into pure modules under `src/domain/**`.

**Parameters:** Use typed object parameters for actions with several related inputs (`saveWorkflowProcessAction` in `src/server/actions/admin-workflow.ts`).

**Return Values:** Prefer explicit result unions/objects and typed domain values over implicit mutation.

## Module Design

**Exports:** Export named functions and types; use default exports where required by Next.js route conventions or existing component modules.

**Barrel Files:** No universal barrel-file pattern detected. Import the owning module directly.

---

*Convention analysis: 2026-11-23*
