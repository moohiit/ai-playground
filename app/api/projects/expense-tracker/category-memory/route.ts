import { NextResponse } from "next/server";
import { getCategoryMemory } from "@/modules/expense-tracker/service";
import { requireAuth } from "@/lib/auth";
import { handleRouteError } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

/** Description → category habits for the signed-in user's add-expense form. */
export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    return NextResponse.json(await getCategoryMemory(auth));
  } catch (err) {
    return handleRouteError(err);
  }
}
