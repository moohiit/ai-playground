import { NextResponse } from "next/server";
import { z } from "zod";
import { inviteGuestToClaim } from "@/modules/expense-tracker/service";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

type Params = { params: Promise<{ id: string; guestId: string }> };

const schema = z.object({ email: z.string().email("Enter a valid email") }).strict();

// Invite the real person behind a guest. Accepting hands them the guest's
// place and every expense recorded for that guest in this group.
export async function POST(req: Request, ctx: Params) {
  const params = await ctx.params;
  try {
    const auth = await requireAuth(req);
    const body = await req.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid input");
    }
    const result = await inviteGuestToClaim(
      params.id,
      decodeURIComponent(params.guestId),
      parsed.data.email,
      auth
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
