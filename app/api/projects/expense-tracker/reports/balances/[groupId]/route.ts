import { NextResponse } from "next/server";
import { getGroupBalances } from "@/modules/expense-tracker/service";
import { requireAuth } from "@/lib/auth";
import { handleRouteError } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

type Params = { params: Promise<{ groupId: string }> };

export async function GET(req: Request, ctx: Params) {
  const params = await ctx.params;
  try {
    const auth = await requireAuth(req);
    const result = await getGroupBalances(params.groupId, auth);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
