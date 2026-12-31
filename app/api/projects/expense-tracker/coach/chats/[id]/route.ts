import { NextResponse } from "next/server";
import {
  deleteCoachChat,
  getCoachChat,
  setCoachActionStatus,
} from "@/modules/expense-tracker/coach/chats";
import { coachActionStatusSchema } from "@/modules/expense-tracker/schemas";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

type Params = { params: Promise<{ id: string }> };

// One saved coach chat. Only the owner can see or change it; anyone else gets 404.
export async function GET(req: Request, ctx: Params) {
  const params = await ctx.params;
  try {
    const auth = await requireAuth(req);
    return NextResponse.json(await getCoachChat(params.id, auth));
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(req: Request, ctx: Params) {
  const params = await ctx.params;
  try {
    const auth = await requireAuth(req);
    return NextResponse.json(await deleteCoachChat(params.id, auth));
  } catch (err) {
    return handleRouteError(err);
  }
}

// { actionId, status: "done" | "dismissed" } — what the user did with an action card.
export async function PATCH(req: Request, ctx: Params) {
  const params = await ctx.params;
  try {
    const auth = await requireAuth(req);
    const body = await req.json().catch(() => null);
    const parsed = coachActionStatusSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");
    }
    return NextResponse.json(
      await setCoachActionStatus(params.id, parsed.data.actionId, parsed.data.status, auth)
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
