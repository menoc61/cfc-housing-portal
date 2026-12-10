# Codebase Concerns

**Analysis Date:** 2026-11-23

## Tech Debt

**Large multi-responsibility modules:**
- Issue: Several application modules are unusually large and combine multiple workflows or presentation concerns, raising the cost of review and increasing the chance that a focused change affects unrelated behavior.
- Files: `src/server/email/defaults.ts` (846 lines), `src/server/storage/upload.ts` (758 lines), `src/server/actions/dossiers.ts` (606 lines), `src/components/kyc/kyc-wizard.tsx` (498 lines), `src/server/notifications/notify.ts` (413 lines).
- Impact: Changes require broad context and make boundaries harder to test independently.
- Fix approach: Split along existing domain operations and keep public exports stable; start with `src/server/storage/upload.ts` by separating orchestration, object verification, and notification work, then add focused tests around each extracted unit.

## Known Bugs

No confirmed runtime bugs were identified during this static review. Existing tests include local end-to-end workflows under `src/server/actions/` and focused storage helper tests under `src/server/storage/`.

## Security Considerations

**Public address lookup depends on application-level throttling:**
- Risk: `searchAddressAction` accepts caller-provided query and country codes without authentication, query length cap, or per-user/IP rate limit. The process-local queue in `src/server/address/nominatim.ts` spaces calls by about one second, but requests can still accumulate in memory and separate server instances do not share that limit.
- Files: `src/server/actions/address.ts`, `src/server/address/nominatim.ts`.
- Current mitigation: The provider is fixed to the Nominatim endpoint, responses have a six-second timeout, results are cached for ten minutes, and calls are serialized within one process.
- Recommendations: Bound query and country-code inputs, add a shared rate limiter or provider proxy policy, and cap/expire cache entries so traffic cannot grow the queue and map without bound.

**Privileged storage client is used in upload verification:**
- Risk: Confirming an upload invokes service-role storage operations to list and download the object. A future authorization regression around `confirmUpload` could turn this into a privileged file access path.
- Files: `src/server/storage/upload.ts` (`verifyStoredObject`, `confirmUpload`).
- Current mitigation: Confirmation reads the document through the authenticated Supabase client, checks document identity/path/checksum and actor authorization, and constrains candidate uploads by type and size before issuing a signed upload URL.
- Recommendations: Preserve these checks before every privileged operation, keep the service client server-only, and add orchestration-level tests for cross-user, cross-dossier, and malformed-path rejection.

## Performance Bottlenecks

**Serialized external address requests:**
- Problem: A single module-level promise queue serializes all uncached address searches for a process at a minimum interval of 1.1 seconds.
- Files: `src/server/address/nominatim.ts`.
- Cause: The queue enforces the upstream provider's usage policy, but a burst of distinct queries waits in FIFO order and the in-memory cache has no maximum size.
- Improvement path: Keep the upstream quota protection, but set a queue bound and cache eviction policy; measure queue wait time and move coordination to shared infrastructure if deployments run multiple instances.

**Upload confirmation downloads the complete object for hashing:**
- Problem: Each confirmation downloads the stored file to memory to recompute its SHA-256 checksum.
- Files: `src/server/storage/upload.ts` (`verifyStoredObject`).
- Cause: This verifies integrity independently of the browser-provided checksum, but memory and bandwidth scale with concurrent uploads up to the configured 20 MiB bound.
- Improvement path: Retain server-side integrity verification; if concurrency becomes material, use streaming hash support or storage-provided verified checksums and enforce concurrency limits.

## Fragile Areas

**Document upload orchestration:**
- Files: `src/server/storage/upload.ts`, `src/server/storage/validation.ts`, `src/server/storage/version-chain.ts`, `src/server/storage/actions.ts`.
- Why fragile: The flow spans database state, signed storage URLs, object verification, version chaining, audit records, and notifications. Partial failures must not leave records in misleading states.
- Safe modification: Preserve the sequence and authenticated-client checks in `requestSignedUpload` and `confirmUpload`; treat cleanup and state transitions as part of the operation contract.
- Test coverage: Focused tests exist for `checksum.ts`, `paths.ts`, `validation.ts`, and `version-chain.ts`; no directly named unit test for the full `upload.ts` orchestration was found.

**Access policy is enforced across middleware, actions, and database policies:**
- Files: `middleware.ts`, `src/config/rbac/route-access.ts`, `src/domain/policies/permissions.ts`, `src/domain/policies/scope.ts`, `supabase/migrations/`, `supabase/tests/`.
- Why fragile: Route visibility alone is not authorization; the same capability and dossier scope must remain enforced at action/RPC and RLS boundaries.
- Safe modification: Make policy changes at the authoritative server/database boundary and keep route checks aligned; include negative tests for adjacent roles and out-of-scope records.
- Test coverage: The repository has SQL security tests under `supabase/tests/` and Vitest action tests, but each new capability needs matching server and database coverage.

## Scaling Limits

**Process-local address controls:**
- Current capacity: One uncached provider request per process approximately every 1.1 seconds.
- Limit: Queue, cache, and last-call state are local to a Node process, so horizontally scaled instances can collectively exceed the upstream rate and traffic surges can create long waits.
- Scaling path: Use a shared limiter/cache or a dedicated address service if the application is deployed with multiple concurrent instances.

## Dependencies at Risk

No dependency with a clearly evidenced abandonment or replacement risk was identified from the repository files reviewed. The address service depends on the public Nominatim endpoint and its usage policy, which is an operational dependency rather than a package dependency.

## Missing Critical Features

**Shared rate limiting for public lookup:**
- Problem: Address lookup has no cross-instance rate limit or queue bound.
- Blocks: Predictable provider quota compliance and bounded latency under burst traffic.

## Test Coverage Gaps

**Upload workflow integration:**
- What's not tested: The complete authorization-to-signed-upload-to-server-confirmation orchestration is not covered by a focused `upload.test.ts` in `src/server/storage/`.
- Files: `src/server/storage/upload.ts`, `src/server/storage/actions.ts`.
- Risk: Regressions in cleanup, authorization checks, checksum verification, or state transitions could escape helper-level tests.
- Priority: High

**Address lookup abuse and queue behavior:**
- What's not tested: Bounds and behavior for oversized input, bursts of distinct queries, provider failures, and multi-instance throttling.
- Files: `src/server/address/nominatim.ts`, `src/server/actions/address.ts`.
- Risk: Excessive queue delay, memory use, or upstream quota exhaustion could go unnoticed.
- Priority: Medium

---

*Concerns audit: 2026-11-23*
