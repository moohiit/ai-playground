import { NextResponse } from "next/server";
import { deleteAccount } from "@/modules/expense-tracker/service";
import { requireAuth } from "@/lib/auth";
import { handleRouteError } from "@/lib/apiError";
import { removeDemoAccount } from "@/lib/demoAccounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function DELETE(req: Request) {
  try {
    const auth = await requireAuth(req);
    // A demo account that deletes itself goes the way an expired one does,
    // which also clears what it made outside the tracker. For anyone else
    // this is a no-op that answers false.
    if (await removeDemoAccount(auth.userId)) {
      return NextResponse.json({ deleted: true });
    }
    const result = await deleteAccount(auth);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
