import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { CLIENT_PHONE, COACH_PHONE, fakeQuo, freshDb } from "./helpers";
import { checkCode, requestCode, upsertUser, CODE_MAX_TRIES, MAX_FAILS } from "../src/lib/users";
import { loginCodes, users } from "../src/lib/schema";
import type { Sender } from "../src/lib/quo";

const SECRET = "test-secret-that-is-at-least-32-characters-long";
const T0 = new Date("2026-12-16T20:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const codeIn = (text: string) => /(\d{6})/.exec(text)![1];

async function ask(db: Awaited<ReturnType<typeof freshDb>>, who: string, now = T0, send?: Sender) {
  const quo = fakeQuo();
  const r = await requestCode(db, { send: send ?? quo.send, secret: SECRET, now }, who);
  return { r, quo, code: quo.sent.length ? codeIn(quo.sent[0].content) : "" };
}

describe("login by texted code", () => {
  it("texts a 6-digit code to the login's own phone and logs in with it, once", async () => {
    const db = await freshDb();
    const { r, quo, code } = await ask(db, "  HIM@example.com ");
    expect(r).toMatchObject({ state: "sent", userId: 1, phoneHint: "(•••) •••-0100" });
    expect(quo.sent).toHaveLength(1);
    expect(quo.sent[0].to).toBe(CLIENT_PHONE);
    expect(quo.sent[0].content).toMatch(/^Show Up login code: \d{6}\. It works for 10 minutes\./);

    const ok = await checkCode(db, { secret: SECRET, now: at(2) }, 1, code);
    expect(ok.ok && ok.user.email).toBe("him@example.com");
    const again = await checkCode(db, { secret: SECRET, now: at(3) }, 1, code);
    expect(again.ok).toBe(false);
  });

  it("finds a login by mobile number in any US format, and texts the coach on her own phone", async () => {
    const db = await freshDb();
    for (const who of ["(213) 555-0101", "213-555-0101", "+1 213 555 0101", "2135550101"]) {
      const quo = fakeQuo();
      const r = await requestCode(db, { send: quo.send, secret: SECRET, now: at(0) }, who);
      expect(r.state === "sent" && r.userId).toBe(2);
      expect(quo.sent[0].to).toBe(COACH_PHONE);
      await db.delete(loginCodes); // keep under the per-window limit
    }
  });

  it("never stores the code itself", async () => {
    const db = await freshDb();
    const { code } = await ask(db, "him@example.com");
    const [row] = await db.select().from(loginCodes);
    expect(row.codeHash).not.toContain(code);
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses unknown logins and logins with no phone, and texts nobody", async () => {
    const db = await freshDb();
    expect((await ask(db, "stranger@example.com")).r.state).toBe("not_found");
    expect((await ask(db, "4155550199")).r.state).toBe("not_found");
    expect((await ask(db, "")).r.state).toBe("not_found");
    await db.update(users).set({ phone: null }).where(eq(users.id, 2));
    const { r, quo } = await ask(db, "her@example.com");
    expect(r.state).toBe("no_phone");
    expect(quo.sent).toHaveLength(0);
  });

  it("stops working after 10 minutes", async () => {
    const db = await freshDb();
    const { code } = await ask(db, "him@example.com");
    expect((await checkCode(db, { secret: SECRET, now: at(10.5) }, 1, code)).ok).toBe(false);
  });

  it("a new code replaces the old one", async () => {
    const db = await freshDb();
    const first = await ask(db, "him@example.com", at(0));
    const second = await ask(db, "him@example.com", at(1));
    expect((await checkCode(db, { secret: SECRET, now: at(2) }, 1, first.code)).ok).toBe(first.code === second.code);
    expect((await checkCode(db, { secret: SECRET, now: at(2) }, 1, second.code)).ok).toBe(first.code !== second.code);
  });

  it(`dies after ${CODE_MAX_TRIES} wrong tries, even if the right one comes next`, async () => {
    const db = await freshDb();
    const { code } = await ask(db, "him@example.com");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < CODE_MAX_TRIES; i++) expect((await checkCode(db, { secret: SECRET, now: at(1) }, 1, wrong)).ok).toBe(false);
    expect((await checkCode(db, { secret: SECRET, now: at(1) }, 1, code)).ok).toBe(false);
  });

  it("accepts the code with spaces, and a code for one person never logs in the other", async () => {
    const db = await freshDb();
    const him = await ask(db, "him@example.com");
    expect((await checkCode(db, { secret: SECRET, now: at(1) }, 2, him.code)).ok).toBe(false);
    const spaced = `${him.code.slice(0, 3)} ${him.code.slice(3)}`;
    expect((await checkCode(db, { secret: SECRET, now: at(1) }, 1, spaced)).ok).toBe(true);
  });

  it("allows 3 codes per 15 minutes, so nobody can flood a phone", async () => {
    const db = await freshDb();
    const quo = fakeQuo();
    const states = [];
    for (let i = 0; i < 4; i++) states.push((await requestCode(db, { send: quo.send, secret: SECRET, now: at(i) }, "him@example.com")).state);
    expect(states).toEqual(["sent", "sent", "sent", "too_many"]);
    expect(quo.sent).toHaveLength(3);
    expect((await requestCode(db, { send: quo.send, secret: SECRET, now: at(16) }, "him@example.com")).state).toBe("sent");
  });

  it(`locks the login for 15 minutes after ${MAX_FAILS} wrong codes`, async () => {
    const db = await freshDb();
    for (let i = 0; i < MAX_FAILS; i++) await checkCode(db, { secret: SECRET, now: at(0) }, 1, "123456");
    const { r } = await ask(db, "him@example.com", at(1));
    expect(r.state).toBe("too_many");
    const later = await ask(db, "him@example.com", at(16));
    expect(later.r.state).toBe("sent");
    expect((await checkCode(db, { secret: SECRET, now: at(17) }, 1, later.code)).ok).toBe(true);
  });

  it("a text that fails leaves no working code; test mode sends nothing and hands the code back", async () => {
    const db = await freshDb();
    const failing: Sender = async () => ({ state: "failed", error: "Quo answered 500" });
    expect((await ask(db, "him@example.com", at(0), failing)).r.state).toBe("send_failed");
    const [row] = await db.select().from(loginCodes);
    expect(row.usedAt).not.toBeNull();

    const dry: Sender = async () => ({ state: "dry_run" });
    const r = await requestCode(db, { send: dry, secret: SECRET, now: at(1) }, "him@example.com");
    expect(r.state).toBe("test_mode");
    if (r.state === "test_mode") expect((await checkCode(db, { secret: SECRET, now: at(2) }, 1, r.code)).ok).toBe(true);
  });

  it("refuses a code checked with a different secret", async () => {
    const db = await freshDb();
    const { code } = await ask(db, "him@example.com");
    expect((await checkCode(db, { secret: SECRET + "x", now: at(1) }, 1, code)).ok).toBe(false);
  });

  it("the setup step changes names and keeps the phone when none is given", async () => {
    const db = await freshDb();
    await upsertUser(db, { email: "HER@example.com", role: "coach", name: "Micah", phone: null });
    const [u] = await db.select().from(users).where(eq(users.id, 2));
    expect(u.name).toBe("Micah");
    expect(u.phone).toBe(COACH_PHONE);
  });
});
