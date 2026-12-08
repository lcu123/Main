import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isToOurNumber, parseInbound, quoSend, verifyQuoSignature } from "@/lib/quo";
import { handleInbound } from "@/lib/checkins";
import { resendEmail } from "@/lib/notify";

export const dynamic = "force-dynamic";

/**
 * Quo calls this for every message on the inbox. Only a signed, incoming text
 * from the client's own mobile to our number does anything; everything else
 * gets a plain 200 so Quo stops resending it.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 256 * 1024) return new NextResponse("too large", { status: 413 });
  if (!verifyQuoSignature(req.headers, raw, process.env.QUO_WEBHOOK_SECRET ?? "")) {
    return new NextResponse("bad signature", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true, ignored: "not json" });
  }
  const msg = parseInbound(payload);
  if (!msg) return NextResponse.json({ ok: true, ignored: "not an incoming text" });
  if (!isToOurNumber(msg)) return NextResponse.json({ ok: true, ignored: "not our number" });
  const r = await handleInbound(getDb(), msg, { send: quoSend, email: resendEmail });
  return NextResponse.json({ ok: true, result: r.result });
}
