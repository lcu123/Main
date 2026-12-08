import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { DateTime } from "luxon";
import { freshDb, client, coach, fakeQuo, fakeEmail, CLIENT_PHONE, COACH_PHONE, STRANGER } from "./helpers";
import { tick, handleInbound, parseReply, markSeen, listCheckIns } from "../src/lib/checkins";
import { parseInbound, verifyQuoSignature, isToOurNumber, quoSend, type Inbound } from "../src/lib/quo";
import { addTask, commitTask, saveLeverage } from "../src/lib/tasks";
import { finishOnboarding, saveSchedule, getProfile, setNextCall } from "../src/lib/profile";
import { checkIns, profile, tasks, users } from "../src/lib/schema";
import type { DB } from "../src/lib/db";

const pt = (iso: string) => DateTime.fromISO(iso, { zone: "America/Los_Angeles" }).toJSDate();

async function ready(db: DB) {
  await saveSchedule(db, client, {
    callDay: 1,
    callTime: "06:00",
    clientPhone: CLIENT_PHONE,
    checkInSchedule: [
      { day: 3, time: "12:00" },
      { day: 5, time: "12:00" },
    ],
  });
  await finishOnboarding(db, client, true);
}

function inbound(text: string, from = CLIENT_PHONE, id = `AC-${Math.random()}`): Inbound {
  return { id, from, to: ["+19167768826"], phoneNumberId: "PNtest", text, createdAt: new Date() };
}

describe("scheduled texts", () => {
  it("sends each check-in once, even if two runs overlap", async () => {
    const db = await freshDb();
    await ready(db);
    const t = await addTask(db, client, { title: "Recruit 10 D2D reps", milestoneId: null });
    await saveLeverage(db, client, t.id, [5, 5, 5, 5, 5, 5]);
    await commitTask(db, coach, t.id, { week: "2026-12-14", plannedHours: 3, whenPlanned: "" });
    const quo = fakeQuo();
    const mail = fakeEmail();
    const now = pt("2026-12-16T12:05:00"); // Wednesday
    const [a, b] = await Promise.all([
      tick(db, { send: quo.send, email: mail.email, now }),
      tick(db, { send: quo.send, email: mail.email, now }),
    ]);
    await tick(db, { send: quo.send, email: mail.email, now: pt("2026-12-16T12:20:00") });
    expect(quo.sent).toHaveLength(1);
    expect(a.length + b.length).toBe(1);
    expect(quo.sent[0].to).toBe(CLIENT_PHONE);
    expect(quo.sent[0].content).toContain("Recruit 10 D2D reps");
    const [row] = await db.select().from(checkIns);
    expect(row.taskId).toBe(t.id);
    expect(row.state).toBe("sent");
  });

  it("sends nothing at night, on other days, or once the slot is stale", async () => {
    const db = await freshDb();
    await ready(db);
    const quo = fakeQuo();
    const deps = (iso: string) => ({ send: quo.send, email: fakeEmail().email, now: pt(iso) });
    await tick(db, deps("2026-12-15T12:05:00")); // Tuesday
    await tick(db, deps("2026-12-16T11:55:00")); // before
    await tick(db, deps("2026-12-16T14:30:00")); // 2.5h late
    expect(quo.sent).toHaveLength(0);
  });

  it("sends nothing before onboarding is finished, or while paused", async () => {
    const db = await freshDb();
    const quo = fakeQuo();
    await saveSchedule(db, client, { callDay: 1, callTime: "06:00", clientPhone: CLIENT_PHONE, checkInSchedule: [{ day: 3, time: "12:00" }] });
    await tick(db, { send: quo.send, email: fakeEmail().email, now: pt("2026-12-16T12:05:00") });
    await finishOnboarding(db, client, true);
    await db.update(profile).set({ textsPaused: true });
    await tick(db, { send: quo.send, email: fakeEmail().email, now: pt("2026-12-16T12:05:00") });
    expect(quo.sent).toHaveLength(0);
  });

  it("asks about blockers when nothing is committed", async () => {
    const db = await freshDb();
    await ready(db);
    const quo = fakeQuo();
    await tick(db, { send: quo.send, email: fakeEmail().email, now: pt("2026-12-16T12:05:00") });
    expect(quo.sent[0].content).toMatch(/anything blocking you/);
  });

  it("follows up once after 4 hours with no reply, and not at all after a reply", async () => {
    const db = await freshDb();
    await ready(db);
    const quo = fakeQuo();
    const d = (iso: string) => ({ send: quo.send, email: fakeEmail().email, now: pt(iso) });
    await tick(db, d("2026-12-16T12:00:00"));
    await tick(db, d("2026-12-16T15:59:00"));
    expect(quo.sent).toHaveLength(1);
    await tick(db, d("2026-12-16T16:00:00"));
    await tick(db, d("2026-12-16T16:15:00"));
    expect(quo.sent).toHaveLength(2);
    expect(quo.sent[1].content).toMatch(/last text/);

    // Friday: he replies, so no follow-up.
    await tick(db, d("2026-12-18T12:00:00"));
    await handleInbound(db, inbound("2 working on it"), d("2026-12-18T12:30:00"));
    await tick(db, d("2026-12-18T16:30:00"));
    expect(quo.sent).toHaveLength(3);
  });

  it("skips a follow-up that would land at night instead of sending it next morning", async () => {
    const db = await freshDb();
    await saveSchedule(db, client, { callDay: 1, callTime: "06:00", clientPhone: CLIENT_PHONE, checkInSchedule: [{ day: 3, time: "19:00" }] });
    await finishOnboarding(db, client, true);
    const quo = fakeQuo();
    const d = (iso: string) => ({ send: quo.send, email: fakeEmail().email, now: pt(iso) });
    await tick(db, d("2026-12-16T19:00:00"));
    await tick(db, d("2026-12-16T23:30:00"));
    await tick(db, d("2026-12-17T08:00:00"));
    expect(quo.sent).toHaveLength(1);
  });

  it("reminds him the evening before the call, once", async () => {
    const db = await freshDb();
    await ready(db);
    await setNextCall(db, pt("2026-12-21T06:00:00")); // Monday
    const quo = fakeQuo();
    const d = (iso: string) => ({ send: quo.send, email: fakeEmail().email, now: pt(iso) });
    await tick(db, d("2026-12-20T17:55:00"));
    expect(quo.sent).toHaveLength(0);
    await tick(db, d("2026-12-20T18:00:00"));
    await tick(db, d("2026-12-20T19:00:00"));
    expect(quo.sent).toHaveLength(1);
    expect(quo.sent[0].content).toBe(
      "Weekly call tomorrow, Monday at 6:00 AM. Take 10 mins tonight to think about your highest-leverage opportunities.",
    );
  });

  it("never texts a number that isn't the client or the coach", async () => {
    const db = await freshDb();
    await ready(db);
    // Even if the stored client number were changed behind the app's back, only users' numbers are allowed:
    await db.update(users).set({ phone: STRANGER }).where(eq(users.role, "client"));
    const quo = fakeQuo();
    await tick(db, { send: quo.send, email: fakeEmail().email, now: pt("2026-12-16T12:05:00") });
    expect(quo.sent.every((s) => s.to === STRANGER || s.to === COACH_PHONE)).toBe(true);
  });
});

describe("replies", () => {
  let db: DB;
  beforeEach(async () => {
    db = await freshDb();
    await ready(db);
  });

  it("reads 1/2/3 and a note", () => {
    expect(parseReply("3")).toEqual({ status: "done", note: "" });
    expect(parseReply(" 2 - stuck on the ad copy")).toEqual({ status: "inProgress", note: "stuck on the ad copy" });
    expect(parseReply("1: not yet")).toEqual({ status: "notStarted", note: "not yet" });
    expect(parseReply("30 doors knocked")).toEqual({ status: null, note: "30 doors knocked" });
    expect(parseReply("Busy day")).toEqual({ status: null, note: "Busy day" });
  });

  it("logs his reply on the check-in, marks the task done on 3, and emails the coach", async () => {
    const t = await addTask(db, client, { title: "Hire SEO person", milestoneId: null });
    await commitTask(db, coach, t.id, { week: "2026-12-14", plannedHours: 1, whenPlanned: "" });
    const quo = fakeQuo();
    const mail = fakeEmail();
    await tick(db, { send: quo.send, email: mail.email, now: pt("2026-12-16T12:00:00") });
    const r = await handleInbound(db, inbound("3 hired!"), { send: quo.send, email: mail.email, now: pt("2026-12-16T13:00:00") });
    expect(r).toMatchObject({ result: "logged", markedDone: true });
    const [task] = await db.select().from(tasks).where(eq(tasks.id, t.id));
    expect(task.status).toBe("done");
    const [c] = await db.select().from(checkIns);
    expect(c.replyText).toBe("3 hired!");
    expect(c.parsedStatus).toBe("done");
    expect(c.seenByCoach).toBe(false);
    expect(mail.mails).toHaveLength(1);
    expect(mail.mails[0].to).toBe("her@example.com");
    expect(mail.mails[0].text).toContain("3 hired!");
  });

  it("texts the coach instead when she picked text alerts", async () => {
    await db.update(profile).set({ coachAlert: "text" });
    const quo = fakeQuo();
    await handleInbound(db, inbound("Rough week"), { send: quo.send, email: fakeEmail().email });
    expect(quo.sent).toEqual([{ to: COACH_PHONE, content: 'He replied to his check-in: "Rough week"' }]);
  });

  it("ignores texts from anyone else on the shared number, and Quo's resends", async () => {
    const quo = fakeQuo();
    const mail = fakeEmail();
    const deps = { send: quo.send, email: mail.email };
    expect(await handleInbound(db, inbound("Who is this?", STRANGER), deps)).toMatchObject({ result: "ignored" });
    const m = inbound("Hello", CLIENT_PHONE, "AC-same");
    expect(await handleInbound(db, m, deps)).toMatchObject({ result: "logged" });
    expect(await handleInbound(db, m, deps)).toEqual({ result: "duplicate" });
    expect(await db.select().from(checkIns)).toHaveLength(1);
    expect(mail.mails).toHaveLength(1);
  });

  it("a reply to the follow-up lands on the original check-in", async () => {
    const quo = fakeQuo();
    const d = (iso: string) => ({ send: quo.send, email: fakeEmail().email, now: pt(iso) });
    await tick(db, d("2026-12-16T12:00:00"));
    await tick(db, d("2026-12-16T16:00:00"));
    await handleInbound(db, inbound("Sorry, slammed today"), d("2026-12-16T16:30:00"));
    const rows = await db.select().from(checkIns);
    const original = rows.find((r) => r.kind === "checkin")!;
    expect(original.replyText).toBe("Sorry, slammed today");
  });

  it("the coach marks replies seen and adds a note", async () => {
    const r = await handleInbound(db, inbound("Hi"), { send: fakeQuo().send, email: fakeEmail().email });
    if (r.result !== "logged") throw new Error("not logged");
    await expect(markSeen(db, client, r.checkInId)).rejects.toThrow();
    await markSeen(db, coach, r.checkInId, "Ask him about this Monday");
    const [{ c }] = await listCheckIns(db);
    expect(c.seenByCoach).toBe(true);
    expect(c.coachNote).toBe("Ask him about this Monday");
  });
});

describe("Quo webhooks", () => {
  const secretBytes = Buffer.from("super-secret-signing-key-bytes!!");
  const whsec = "whsec_" + secretBytes.toString("base64");
  const body = JSON.stringify({
    id: "EV1",
    apiVersion: "2026-03-30",
    type: "message.received",
    data: {
      resource: { id: "AC123", text: "3 done", direction: "incoming", createdAt: "2026-12-16T20:00:00Z" },
      context: { senderIdentifier: CLIENT_PHONE, recipientIdentifiers: ["+19167768826"], phoneNumberId: "PNr45WWUoC" },
    },
  });
  const h = (o: Record<string, string>) => new Headers(o);

  it("accepts a correctly signed current-style delivery", () => {
    const now = new Date("2026-12-16T20:00:00Z");
    const ts = String(Math.floor(now.getTime() / 1000));
    const sig = createHmac("sha256", secretBytes).update(`msg_1.${ts}.${body}`).digest("base64");
    const headers = h({ "webhook-id": "msg_1", "webhook-timestamp": ts, "webhook-signature": `v1,AAAA v1,${sig}` });
    expect(verifyQuoSignature(headers, body, whsec, now)).toBe(true);
    expect(verifyQuoSignature(headers, body + " ", whsec, now)).toBe(false);
    expect(verifyQuoSignature(headers, body, whsec, new Date(now.getTime() + 301_000))).toBe(false);
    expect(verifyQuoSignature(headers, body, "whsec_" + Buffer.from("wrong").toString("base64"), now)).toBe(false);
  });

  it("accepts a correctly signed legacy delivery", () => {
    const now = new Date("2026-12-16T20:00:00Z");
    const ts = String(now.getTime());
    const key = secretBytes.toString("base64");
    const sig = createHmac("sha256", secretBytes).update(`${ts}.${body}`).digest("base64");
    expect(verifyQuoSignature(h({ "openphone-signature": `hmac;1;${ts};${sig}` }), body, key, now)).toBe(true);
    expect(verifyQuoSignature(h({ "openphone-signature": `hmac;1;${ts};${sig}x` }), body, key, now)).toBe(false);
  });

  it("refuses an unsigned delivery", () => {
    expect(verifyQuoSignature(h({}), body, whsec)).toBe(false);
    expect(verifyQuoSignature(h({ "webhook-id": "x", "webhook-timestamp": "1", "webhook-signature": "v1,x" }), body, "")).toBe(false);
  });

  it("reads both payload shapes", () => {
    const cur = parseInbound(JSON.parse(body))!;
    expect(cur).toMatchObject({ id: "AC123", from: CLIENT_PHONE, text: "3 done", phoneNumberId: "PNr45WWUoC" });
    const legacy = parseInbound({
      object: {
        type: "message.received",
        data: { object: { id: "AC9", from: CLIENT_PHONE, to: "+19167768826", body: "hi", direction: "incoming", phoneNumberId: "PNr45WWUoC" } },
      },
    })!;
    expect(legacy).toMatchObject({ id: "AC9", from: CLIENT_PHONE, to: ["+19167768826"], text: "hi" });
    expect(parseInbound({ type: "message.delivered", data: {} })).toBeNull();
    expect(parseInbound({ type: "message.received", data: { resource: { id: "x", direction: "outgoing" }, context: { senderIdentifier: "+1" } } })).toBeNull();
  });

  it("only takes texts to our own Quo number", () => {
    const m = parseInbound(JSON.parse(body))!;
    process.env.QUO_FROM_NUMBER = "PNr45WWUoC";
    expect(isToOurNumber(m)).toBe(true);
    process.env.QUO_FROM_NUMBER = "PNsomethingElse";
    expect(isToOurNumber(m)).toBe(false);
    process.env.QUO_FROM_NUMBER = "+19167768826";
    expect(isToOurNumber(m)).toBe(true);
    delete process.env.QUO_FROM_NUMBER;
    expect(isToOurNumber(m)).toBe(false);
  });
});

describe("sending through Quo", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("sends nothing unless TEXTS_MODE=live", async () => {
    delete process.env.TEXTS_MODE;
    expect(await quoSend("+19165550100", "hi")).toEqual({ state: "dry_run" });
  });

  it("posts the documented request and reads the message id", async () => {
    process.env.TEXTS_MODE = "live";
    process.env.QUO_API_KEY = "key123";
    process.env.QUO_FROM_NUMBER = "PNr45WWUoC";
    const seen: { url: string; init: RequestInit }[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ data: { id: "AC777" } }), { status: 202 });
    }) as typeof fetch;
    try {
      expect(await quoSend("+19165550100", "hello")).toEqual({ state: "sent", id: "AC777" });
    } finally {
      globalThis.fetch = real;
    }
    expect(seen[0].url).toBe("https://api.quo.com/messages");
    const headers = seen[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("key123");
    expect(headers["Quo-Api-Version"]).toBe("2026-03-30");
    expect(JSON.parse(seen[0].init.body as string)).toEqual({ content: "hello", from: "PNr45WWUoC", to: ["+19165550100"] });
  });

  it("reports a failure instead of retrying", async () => {
    process.env.TEXTS_MODE = "live";
    process.env.QUO_API_KEY = "key123";
    process.env.QUO_FROM_NUMBER = "PNr45WWUoC";
    let calls = 0;
    const real = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(JSON.stringify({ message: "Daily Conversation Limit Reached" }), { status: 429 });
    }) as typeof fetch;
    try {
      const r = await quoSend("+19165550100", "hello");
      expect(r.state).toBe("failed");
    } finally {
      globalThis.fetch = real;
    }
    expect(calls).toBe(1);
  });
});

describe("profile defaults", () => {
  it("starts with two check-ins a week, Wed and Fri at noon", async () => {
    const db = await freshDb();
    const p = await getProfile(db);
    expect(p.checkInSchedule).toEqual([
      { day: 3, time: "12:00" },
      { day: 5, time: "12:00" },
    ]);
  });
});
