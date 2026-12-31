import { NextResponse } from "next/server";
import { leaveGroup } from "@/modules/expense-tracker/service";
import { requireAuth } from "@/lib/auth";
import { handleRouteError } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

type Params = { params: Promise<{ id: string }> };

/** Leave a group yourself. Refused while you still owe or are owed money in it. */
export async function POST(req: Request, ctx: Params) {
  const params = await ctx.params;
  try {
    const auth = await requireAuth(req);
    return NextResponse.json(await leaveGroup(params.id, auth));
  } catch (err) {
    return handleRouteError(err);
  }
}
