import { NextResponse } from "next/server";
import { acceptMoneyNote } from "@/modules/expense-tracker/service";
import { requireAuth } from "@/lib/auth";
import { handleRouteError } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

type Params = { params: { id: string } };

/** Accept a note someone else linked to you: from then on it counts in your balances. */
export async function POST(req: Request, { params }: Params) {
  try {
    const auth = await requireAuth(req);
    return NextResponse.json(await acceptMoneyNote(params.id, auth));
  } catch (err) {
    return handleRouteError(err);
  }
}
