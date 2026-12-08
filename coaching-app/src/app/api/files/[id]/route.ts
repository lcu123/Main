import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { files } from "@/lib/schema";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new NextResponse("not signed in", { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return new NextResponse("not found", { status: 404 });
  const [f] = await getDb().select().from(files).where(eq(files.id, id));
  if (!f) return new NextResponse("not found", { status: 404 });
  return new NextResponse(new Uint8Array(f.data), {
    headers: {
      // Always a download, never shown inline, so an uploaded page can't run in our origin.
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "Content-Length": String(f.size),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
