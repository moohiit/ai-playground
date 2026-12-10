import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleRouteError } from "@/lib/apiError";
import { clientErrorSchema, logClientError } from "@/modules/expense-tracker/clientErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * Apps report crashes and errors here. Signed-in or not — an error on the
 * login screen matters too; the user is attached when the token is valid.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = clientErrorSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid report");
    }
    const user = await getAuthUser(req).catch(() => null);
    const key =
      user?.userId ??
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      "anonymous";
    return NextResponse.json(await logClientError(parsed.data, { userId: user?.userId ?? null, key }));
  } catch (err) {
    return handleRouteError(err);
  }
}
