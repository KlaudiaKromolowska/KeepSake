import { timingSafeEqual } from "node:crypto";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/keepalive — called once a day by Vercel Cron (apps/web/vercel.json) so the free-tier
 * Supabase project never sees 7 idle days and gets paused, which takes the public demo offline.
 *
 * Only Vercel Cron may call it: it sends `Authorization: Bearer $CRON_SECRET`. The read runs on the
 * anon (RLS) client with no session, so it reaches Postgres but returns no rows — enough activity to
 * count, no data exposed, and never the service-role client (CLAUDE.md).
 */

export const dynamic = "force-dynamic";

const empty = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });

function isAuthorized(header: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret) return empty(500);
  if (!isAuthorized(request.headers.get("authorization"), secret)) return empty(401);

  const supabase = await createClient();
  const { error } = await supabase.from("targets").select("id").limit(1);
  return empty(error ? 503 : 204);
}
