# Technology Stack

**Analysis Date:** 2026-11-23

## Languages

**Primary:**
- TypeScript - Next.js application, React components, server actions, domain and data access code under `src/`.
- SQL - Supabase schema, migrations, policies, functions, seed data, and database tests under `supabase/`.

**Secondary:**
- JavaScript (ES modules) - operational scripts in `scripts/` and build configuration.
- CSS - Tailwind and application styles under `src/styles/`.

## Runtime

**Environment:**
- Node.js - server and build runtime required by Next.js; repository does not pin a Node version (`.nvmrc`/`.node-version` not detected).
- PostgreSQL 15 - local Supabase database version configured in `supabase/config.toml`.

**Package Manager:**
- npm
- Lockfile: `package-lock.json` present.

## Frameworks

**Core:**
- Next.js 15.5.25 - App Router web application and server runtime (`package.json`, `src/app/`).
- React 19 - UI rendering.
- Tailwind CSS 4 with `@tailwindcss/postcss` - styling.
- Supabase - PostgreSQL, Auth, Storage, and Realtime platform (Supabase CLI 3.2.0).

**Testing:**
- Vitest 3.2.4 - application unit/component tests (`vitest.config.ts`).
- Testing Library and jsdom - React DOM testing.
- Node.js built-in test runner - system and script tests under `scripts/`.
- pgTAP via Supabase CLI - database policy and migration tests in `supabase/tests/`.

**Build/Dev:**
- Next.js - development server and production build (`npm run dev`, `npm run build`).
- TypeScript 5 - type checking (`npm run typecheck`).
- ESLint 9 with `eslint-config-next` - linting (`npm run lint`).
- Supabase CLI - local services, migrations, database tests, and seeding.

## Key Dependencies

**Critical:**
- `next`, `react`, `react-dom` - web framework and UI runtime.
- `@supabase/ssr`, `@supabase/supabase-js` - browser/server Supabase clients and authentication session cookies.
- `zod` - runtime validation, including server environment parsing.
- `zustand` - client-side state stores.
- `@dnd-kit/*` - interactive drag-and-drop workflows.

**Infrastructure:**
- `supabase` (dev dependency) - local Supabase CLI.
- `tsx` - TypeScript execution for development scripts.
- `vitest`, `@testing-library/*`, `jsdom` - automated tests.
- `recharts` - charts; `lucide-react` - icons; Radix UI packages - accessible component primitives.

## Configuration

**Environment:**
- `.env.example` documents local, staging, and production variable names; local secrets belong in `.env.local` (do not read or commit it).
- `src/server/env.ts` validates public Supabase URL/key, service-role access, site URL, email providers, and Nominatim settings.
- `supabase/config.toml` configures the local Supabase project and ports.

**Build:**
- `next.config.ts` sets application version and security response headers.
- `tsconfig.json` configures TypeScript and the `@/*` source alias.
- `postcss.config.mjs` configures Tailwind CSS processing.
- `eslint.config.mjs`, `vitest.config.ts`, and `vitest.setup.ts` configure linting and tests.

## Platform Requirements

**Development:**
- Node.js/npm, plus Docker-compatible local Supabase services for full local operation; `npm run system:local` orchestrates startup and migrations.
- For the frontend to connect, configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`; server-side privileged operations also require `SUPABASE_SERVICE_ROLE_KEY`.

**Production:**
- Vercel hosts the Next.js application (documented in `README.md` and `docs/release/2026-11-20-vercel-environment-handoff.md`).
- Supabase provides managed database/auth/storage/realtime services; remote targets are selected explicitly through the system scripts.

---

*Stack analysis: 2026-11-23*
