import { NextResponse } from "next/server";
import { getSettlementHistory } from "@/modules/expense-tracker/service";
import { requireAuth } from "@/lib/auth";
import { handleRouteError } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

type Params = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Params) {
  const params = await ctx.params;
  try {
    const auth = await requireAuth(req);
    const history = await getSettlementHistory(params.id, auth);
    return NextResponse.json({ history });
  } catch (err) {
    return handleRouteError(err);
  }
}
