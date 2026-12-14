import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createClientMock } = vi.hoisted(() => ({ createClientMock: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: createClientMock }));

import { GET } from "./route";

const SECRET = "test-cron-secret";

function request(authorization?: string) {
  return new Request("https://keepsake.test/api/keepalive", {
    headers: authorization ? { authorization } : {},
  });
}

function fakeSupabase(result: { data: unknown; error: unknown }) {
  const calls: { method: string; args: unknown[] }[] = [];
  const builder = {
    select: (...args: unknown[]) => {
      calls.push({ method: "select", args });
      return builder;
    },
    limit: async (...args: unknown[]) => {
      calls.push({ method: "limit", args });
      return result;
    },
  };
  const from = vi.fn((table: string) => {
    calls.push({ method: "from", args: [table] });
    return builder;
  });
  return { client: { from }, calls };
}

describe("GET /api/keepalive", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", SECRET);
    createClientMock.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("rejects a request without the cron secret and never touches the database", async () => {
    const res = await GET(request());
    expect(res.status).toBe(401);
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("rejects a wrong secret", async () => {
    const res = await GET(request("Bearer not-the-secret"));
    expect(res.status).toBe(401);
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("fails closed when CRON_SECRET is not configured", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const res = await GET(request("Bearer "));
    expect(res.status).toBe(500);
    expect(createClientMock).not.toHaveBeenCalled();
  });

  it("runs one minimal RLS-scoped read and returns 204 with no body", async () => {
    const fake = fakeSupabase({ data: [], error: null });
    createClientMock.mockResolvedValue(fake.client);

    const res = await GET(request(`Bearer ${SECRET}`));

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(fake.calls).toEqual([
      { method: "from", args: ["targets"] },
      { method: "select", args: ["id"] },
      { method: "limit", args: [1] },
    ]);
  });

  it("returns 503 when the database read fails, without leaking the error", async () => {
    const fake = fakeSupabase({ data: null, error: { message: "connection refused" } });
    createClientMock.mockResolvedValue(fake.client);

    const res = await GET(request(`Bearer ${SECRET}`));

    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("connection refused");
  });
});
