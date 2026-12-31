import { NextResponse } from "next/server";
import { listGroupActivity } from "@/modules/expense-tracker/service";
import { requireAuth } from "@/lib/auth";
import { handleRouteError } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

type Params = { params: Promise<{ id: string }> };

/** The group's activity timeline, newest first (members only). */
export async function GET(req: Request, ctx: Params) {
  const params = await ctx.params;
  try {
    const auth = await requireAuth(req);
    const limit = Number(new URL(req.url).searchParams.get("limit") ?? 100) || 100;
    return NextResponse.json({ activity: await listGroupActivity(params.id, auth, limit) });
  } catch (err) {
    return handleRouteError(err);
  }
}
