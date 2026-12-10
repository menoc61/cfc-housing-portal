import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getAuthCookieName,
  getServerSupabaseUrl,
  getSiteUrl,
  rewriteSupabaseUrlForBrowser,
} from "./env";

describe("getSiteUrl", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_VERCEL_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    vi.stubEnv("VERCEL_ENV", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses localhost only outside production when no public URL is configured", () => {
    vi.stubEnv("NODE_ENV", "development");

    expect(getSiteUrl()).toBe("http://localhost:3000");
  });

  it("requires a configured public URL in production", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(() => getSiteUrl()).toThrow("NEXT_PUBLIC_SITE_URL est requise");
  });

  it("rejects insecure production URLs", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://cfc-housing-portal.vercel.app");

    expect(() => getSiteUrl()).toThrow("HTTPS valide en production");
  });

  it("uses the current Vercel deployment for preview links", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_URL", "cfc-preview-123.vercel.app");

    expect(getSiteUrl()).toBe("https://cfc-preview-123.vercel.app");
  });

  it("normalizes the configured production site to its origin", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://portal.example.cm/path/");

    expect(getSiteUrl()).toBe("https://portal.example.cm");
  });

  it("allows loopback http URLs for local Docker production testing", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3003/login");

    expect(getSiteUrl()).toBe("http://localhost:3003");
  });
});

describe("Docker client/server Supabase URL helpers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses SUPABASE_URL on the server when provided and falls back to NEXT_PUBLIC_SUPABASE_URL", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
    vi.stubEnv("SUPABASE_URL", "http://host.docker.internal:54321");

    expect(getServerSupabaseUrl()).toBe("http://host.docker.internal:54321");

    vi.stubEnv("SUPABASE_URL", "");
    expect(getServerSupabaseUrl()).toBe("http://127.0.0.1:54321");
  });

  it("derives the same Supabase auth cookie name from the public URL", () => {
    expect(getAuthCookieName("http://127.0.0.1:54321")).toBe("sb-127-auth-token");
    expect(getAuthCookieName("https://xyzcompany.supabase.co")).toBe("sb-xyzcompany-auth-token");
  });

  it("rewrites signed storage URLs from internal Docker origin back to the browser origin", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
    vi.stubEnv("SUPABASE_URL", "http://host.docker.internal:54321");

    expect(
      rewriteSupabaseUrlForBrowser("http://host.docker.internal:54321/storage/v1/object/sign/duc/a.pdf?token=abc"),
    ).toBe("http://127.0.0.1:54321/storage/v1/object/sign/duc/a.pdf?token=abc");
  });
});
