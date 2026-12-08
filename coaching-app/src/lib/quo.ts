import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Quo (formerly OpenPhone) public API, version 2026-03-30.
 *   Send:    POST https://api.quo.com/messages   Authorization: <raw key>   Quo-Api-Version: 2026-03-30
 *   Inbound: webhook "message.received", signed with webhook-id / webhook-timestamp / webhook-signature.
 * Legacy webhooks (openphone-signature header, object.data.object payload) are accepted too.
 */

export const QUO_API_VERSION = "2026-03-30";

export type SendResult =
  | { state: "sent"; id: string | null }
  | { state: "dry_run" }
  // maybeSent: Quo may have sent it anyway (a timeout, a 5xx, a dropped connection).
  // setup: it surely didn't go because of our settings (no key or number, or Quo refused them).
  | { state: "failed"; error: string; maybeSent?: boolean; setup?: boolean };

export type Sender = (to: string, content: string) => Promise<SendResult>;

/** True only when TEXTS_MODE=live. Anything else writes the text to the log and sends nothing. */
export function textsLive(): boolean {
  return (process.env.TEXTS_MODE || "").trim().toLowerCase() === "live";
}

/**
 * Sends one text. Never retried: a timeout can come after Quo already sent it,
 * and a second copy can't be taken back.
 */
export const quoSend: Sender = async (to, content) => {
  if (!textsLive()) return { state: "dry_run" };
  const key = process.env.QUO_API_KEY;
  const from = process.env.QUO_FROM_NUMBER;
  if (!key || !from) return { state: "failed", setup: true, error: "QUO_API_KEY or QUO_FROM_NUMBER is not set." };
  const base = (process.env.QUO_API_BASE || "https://api.quo.com").replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/messages`, {
      method: "POST",
      headers: { Authorization: key, "Quo-Api-Version": QUO_API_VERSION, "Content-Type": "application/json" },
      body: JSON.stringify({ content, from, to: [to] }),
      signal: AbortSignal.timeout(15000),
    });
    const body = (await res.json().catch(() => null)) as { data?: { id?: string }; message?: string } | null;
    if (res.status === 202 || res.ok) return { state: "sent", id: body?.data?.id ?? null };
    const error = `Quo answered ${res.status}: ${body?.message ?? "no message"}`.slice(0, 500);
    // A 4xx is Quo refusing the request, so nothing went. A 5xx can come after Quo queued it.
    return res.status >= 500 ? { state: "failed", maybeSent: true, error } : { state: "failed", setup: true, error };
  } catch (e) {
    const name = (e as Error).name;
    // A timeout may still have sent it; say so rather than guess.
    if (name === "TimeoutError" || name === "AbortError") return { state: "failed", maybeSent: true, error: "Quo did not answer in time. It may or may not have sent; check the Quo inbox." };
    // The connection may have dropped after the request went out, so it may have sent.
    return { state: "failed", maybeSent: true, error: `Could not reach Quo, or lost the connection: ${(e as Error).message}`.slice(0, 500) };
  }
};

// ------------------------------------------------------------------ webhook signatures

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function keyBytes(secret: string): Buffer {
  return Buffer.from(secret.trim().replace(/^whsec_/, ""), "base64");
}

/**
 * Checks a webhook against QUO_WEBHOOK_SECRET. `headers.get` must be case-insensitive (Request.headers is).
 * Rejects deliveries more than 5 minutes from now, so an old one can't be replayed.
 */
export function verifyQuoSignature(
  headers: { get(name: string): string | null },
  rawBody: string,
  secret: string,
  now: Date = new Date(),
): boolean {
  if (!secret) return false;
  const key = keyBytes(secret);
  if (!key.length) return false;

  // Current scheme (Standard Webhooks): sign "{id}.{timestamp}.{body}", HMAC-SHA256, base64.
  const id = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sigs = headers.get("webhook-signature");
  if (id && ts && sigs) {
    const t = Number(ts);
    if (!Number.isFinite(t) || Math.abs(now.getTime() / 1000 - t) > 300) return false;
    const expected = createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest("base64");
    return sigs
      .split(" ")
      .map((s) => s.trim())
      .some((s) => s.startsWith("v1,") && safeEqual(s.slice(3), expected));
  }

  // Legacy scheme: "hmac;1;<timestamp ms>;<base64 sig>", signing "{timestamp}.{body}".
  const legacy = headers.get("openphone-signature");
  if (legacy) {
    const parts = legacy.split(";");
    if (parts.length !== 4 || parts[0] !== "hmac" || parts[1] !== "1") return false;
    const t = Number(parts[2]);
    if (!Number.isFinite(t) || Math.abs(now.getTime() - t) > 300_000) return false;
    const expected = createHmac("sha256", key).update(`${parts[2]}.${rawBody}`).digest("base64");
    return safeEqual(parts[3], expected);
  }
  return false;
}

// ------------------------------------------------------------------ inbound payloads

export type Inbound = {
  id: string;
  from: string;
  to: string[];
  phoneNumberId: string | null;
  text: string;
  createdAt: Date;
};

type AnyObj = Record<string, unknown>;
const obj = (v: unknown): AnyObj => (v && typeof v === "object" ? (v as AnyObj) : {});
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** Pulls an incoming text out of either webhook shape. Anything that isn't one returns null. */
export function parseInbound(payload: unknown): Inbound | null {
  const p = obj(payload);

  // Current: { type: "message.received", data: { resource: {...}, context: {...} } }
  if (p.type === "message.received" && p.data) {
    const resource = obj(obj(p.data).resource);
    const context = obj(obj(p.data).context);
    const id = str(resource.id);
    const from = str(context.senderIdentifier);
    if (!id || !from) return null;
    if (resource.direction && resource.direction !== "incoming") return null;
    const to = Array.isArray(context.recipientIdentifiers) ? (context.recipientIdentifiers.filter((x) => typeof x === "string") as string[]) : [];
    return {
      id,
      from,
      to,
      phoneNumberId: str(context.phoneNumberId),
      text: str(resource.text) ?? "",
      createdAt: new Date(str(resource.createdAt) ?? Date.now()),
    };
  }

  // Legacy: { type: "message.received", data: { object: {...} } } or wrapped in { object: ... }
  const legacy = p.object && obj(p.object).type ? obj(p.object) : p;
  if (legacy.type === "message.received") {
    const m = obj(obj(legacy.data).object);
    const id = str(m.id);
    const from = str(m.from);
    if (!id || !from) return null;
    if (m.direction && m.direction !== "incoming") return null;
    const toRaw = m.to;
    const to = Array.isArray(toRaw) ? (toRaw.filter((x) => typeof x === "string") as string[]) : str(toRaw) ? [toRaw as string] : [];
    return {
      id,
      from,
      to,
      phoneNumberId: str(m.phoneNumberId),
      text: str(m.body) ?? str(m.text) ?? "",
      createdAt: new Date(str(m.createdAt) ?? Date.now()),
    };
  }
  return null;
}

/** Is this text to our own sending number? QUO_FROM_NUMBER may be the PN... id or the E.164 number. */
export function isToOurNumber(msg: Inbound): boolean {
  const ours = (process.env.QUO_FROM_NUMBER || "").trim();
  if (!ours) return false;
  if (ours.startsWith("PN")) return msg.phoneNumberId === ours;
  return msg.to.includes(ours);
}
