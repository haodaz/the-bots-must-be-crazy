// GET /api/receipts: the public pool's totals and its latest receipts (no prompts, no visitors), plus what
// development spent before the pool opened. ?all=1 returns every receipt kept (up to 5,000), for the usage trace.

import { getStore } from "@/server/store.ts";
import dev from "../../../reports/usage-dev.json" with { type: "json" };

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const all = new URL(req.url).searchParams.get("all") === "1";
    const summary = await getStore().summary(all ? 5000 : 300);
    return Response.json({ ok: true, summary, dev });
  } catch (e) {
    return Response.json({ ok: false, message: (e as Error).message, dev }, { status: 500 });
  }
}
