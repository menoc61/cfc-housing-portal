# Testing Patterns

**Analysis Date:** 2026-11-23

## Test Framework

**Runner:**
- Vitest 3.2 with jsdom for app/source tests.
- Config: `vitest.config.ts`; global setup: `vitest.setup.ts`.
- Separate Node built-in tests cover system scripts under `scripts/**/*.test.mjs`.

**Assertion Library:**
- Vitest's `expect`, with `@testing-library/jest-dom` matchers loaded by `vitest.setup.ts`.

**Run Commands:**
```bash
npm test                 # Run Vitest source tests
npm run test:watch       # Run Vitest in watch mode
npm run test:system      # Run Node system-script tests
```

## Test File Organization

**Location:**
- Tests are co-located with source modules and UI route components, e.g. `src/server/actions/admin-workflow.test.ts` and `src/components/data-table/data-table.test.tsx`.
- System script tests sit beside scripts in `scripts/` and `scripts/lib/`.

**Naming:**
- `*.test.ts` for logic/server tests and `*.test.tsx` for React tests; local end-to-end tests use `.e2e.local.test.ts` naming.

**Structure:**
```
src/
├── domain/**       # Pure domain and policy tests
├── lib/**          # Utility tests
├── server/**       # Action, query, and service tests
├── components/**   # React Testing Library tests
└── app/**          # Route-specific component tests
scripts/**/*.test.mjs
```

## Test Structure

**Suite Organization:**
```typescript
describe("admin workflow actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("validates and persists process definitions through the database RPC", async () => {
    const result = await saveWorkflowProcessAction({ /* typed input */ });
    expect(result.ok).toBe(true);
  });
});
```
This pattern is present in `src/server/actions/admin-workflow.test.ts`.

**Patterns:**
- Group cases by module/behavior using `describe` and `it`.
- Reset shared React state in `beforeEach`, as in `src/components/data-table/data-table.test.tsx`.
- Assert observable behavior and meaningful invariants rather than implementation details where practical.

## Mocking

**Framework:** Vitest `vi` mocks and spies.

**Patterns:**
```typescript
const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));
vi.mock("@/server/supabase/server", () => ({
  createServerSupabaseClient: vi.fn(async () => ({ rpc: rpcMock })),
}));
```
This isolates server action dependencies in `src/server/actions/admin-workflow.test.ts`.

**What to Mock:** Mock external boundaries such as Next.js cache/navigation and Supabase clients when testing server actions or components (`src/server/actions/admin-workflow.test.ts`, `vitest.setup.ts`).

**What NOT to Mock:** Keep pure domain rules and utility functions real so tests exercise their behavior (`src/domain/policies/permissions.test.ts`, `src/lib/data-table.test.ts`).

## Fixtures and Factories

**Test Data:** Define small typed fixtures near the test using `const` values (`ROWS` and `COLUMNS` in `src/components/data-table/data-table.test.tsx`).

**Location:** Shared test helpers live under `src/server/testing/`; otherwise fixtures are local to their suites.

## Coverage

**Requirements:** No coverage threshold or coverage script detected in `package.json` or `vitest.config.ts`.

**View Coverage:** No dedicated coverage command is configured.

## Test Types

**Unit Tests:** Pure policy/domain and utility tests are colocated in `src/domain/**` and `src/lib/**`.

**Integration Tests:** Server actions mock auth/Supabase boundaries and verify validation plus RPC arguments; local integration suites are marked `.e2e.local.test.ts` under `src/server/actions/` and `src/server/notifications/`.

**E2E Tests:** No browser automation framework was detected. Local E2E-named suites require local infrastructure/setup and are included by Vitest's `src/**/*.test.ts` glob.

## Common Patterns

**Async Testing:** Use async test callbacks, await the action or Testing Library query, and assert its result (examples: `src/server/actions/admin-workflow.test.ts`, `src/components/data-table/data-table.test.tsx`).

**Error Testing:** Assert explicit failure results and that persistence was not reached for invalid or unauthorized actions (`src/server/actions/admin-workflow.test.ts`).

---

*Testing analysis: 2026-11-23*
