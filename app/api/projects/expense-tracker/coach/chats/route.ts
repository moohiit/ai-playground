import { NextResponse } from "next/server";
import { listCoachChats } from "@/modules/expense-tracker/coach/chats";
import { requireAuth } from "@/lib/auth";
import { handleRouteError } from "@/lib/apiError";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 15;

// The caller's saved coach chats, newest first: { chats: [{ _id, title, preview, updatedAt }] }.
export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    return NextResponse.json(await listCoachChats(auth));
  } catch (err) {
    return handleRouteError(err);
  }
}
