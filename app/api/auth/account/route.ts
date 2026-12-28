import { NextResponse } from "next/server";
import { deleteAccount } from "@/modules/expense-tracker/service";
import { requireAuth } from "@/lib/auth";
import { handleRouteError } from "@/lib/apiError";
import { removeDemoAccount } from "@/lib/demoAccounts";
import { connectDB } from "@/lib/db";
import { Usage } from "@/models/Usage";
import { PdfDocument } from "@/models/PdfDocument";
import { PdfChunk } from "@/models/PdfChunk";
import { YoutubeVideo } from "@/models/YoutubeVideo";
import { YoutubeChunk } from "@/models/YoutubeChunk";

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
    // PDF Chat and YouTube Q&A keep their documents outside the tracker, so
    // deleteAccount does not know about them. Remove them first: deleting an
    // account has to leave nothing of that person behind. The usage log keeps
    // its rows (deleteAccount takes the account id off them), so the limiter
    // key that still carried the id is replaced as well.
    await connectDB();
    await Promise.all([
      PdfChunk.deleteMany({ userId: auth.userId }),
      PdfDocument.deleteMany({ userId: auth.userId }),
      YoutubeChunk.deleteMany({ userId: auth.userId }),
      YoutubeVideo.deleteMany({ userId: auth.userId }),
      Usage.updateMany({ userId: auth.userId }, { $set: { clientKey: "deleted" } }),
    ]);
    const result = await deleteAccount(auth);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}
