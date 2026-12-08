import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/lib/db";
import { tick } from "@/lib/checkins";
import { quoSend } from "@/lib/quo";
import { resendEmail } from "@/lib/notify";

export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Vercel Cron (or any scheduler) calls this every 15 minutes. Safe to call more often. */
export async function GET(req: Request) {
  if (!authorized(req)) return new NextResponse("unauthorized", { status: 401 });
  const actions = await tick(getDb(), { send: quoSend, email: resendEmail });
  return NextResponse.json({ ok: true, actions });
}

export const POST = GET;
