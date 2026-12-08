import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { CLIENT_PHONE, COACH_PHONE, fakeQuo, freshDb } from "./helpers";
import { checkCode, clearCodes, newNonce, requestCode, setPhone, upsertUser, CODE_MAX_TRIES, CODES_PER_DAY, CODES_PER_WINDOW } from "../src/lib/users";
import { loginCodes, users } from "../src/lib/schema";
import type { Sender } from "../src/lib/quo";

const SECRET = "test-secret-that-is-at-least-32-characters-long";
const T0 = new Date("2026-12-16T20:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const codeIn = (text: string) => /(\d{6})/.exec(text)![1];
type Db = Awaited<ReturnType<typeof freshDb>>;

async function ask(db: Db, who: string, now = T0, send?: Sender) {
  const quo = fakeQuo();
  const r = await requestCode(db, { send: send ?? quo.send, secret: SECRET, now }, who);
  const nonce = "nonce" in r ? r.nonce : "";
  return { r, quo, nonce, code: quo.sent.length ? codeIn(quo.sent[0].content) : "" };
}
const check = (db: Db, nonce: string, code: string, now = at(1)) => checkCode(db, { secret: SECRET, now }, nonce, code);
const other = (code: string) => (code === "000000" ? "111111" : "000000");

describe("login by texted code", () => {
  it("texts a 6-digit code to the login's own phone and logs in with it, once", async () => {
    const db = await freshDb();
    const { r, quo, code, nonce } = await ask(db, "  HIM@example.com ");
    expect(r).toMatchObject({ state: "sent", userId: 1 });
    expect(quo.sent).toHaveLength(1);
    expect(quo.sent[0].to).toBe(CLIENT_PHONE);
    expect(quo.sent[0].content).toMatch(/^Show Up login code: \d{6}\. It works for 10 minutes\./);

    const ok = await check(db, nonce, code, at(2));
    expect(ok.ok && ok.user.email).toBe("him@example.com");
    expect((await check(db, nonce, code, at(3))).ok).toBe(false);
  });

  it("finds a login by mobile number in any US format, and texts the coach on her own phone", async () => {
    const db = await freshDb();
    for (const who of ["(213) 555-0101", "213-555-0101", "+1 213 555 0101", "2135550101"]) {
      const quo = fakeQuo();
      const r = await requestCode(db, { send: quo.send, secret: SECRET, now: at(0) }, who);
      expect(r.state === "sent" && r.userId).toBe(2);
      expect(quo.sent[0].to).toBe(COACH_PHONE);
      await db.delete(loginCodes); // keep under the limits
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
    const { code, nonce } = await ask(db, "him@example.com");
    expect((await check(db, nonce, code, at(10.5))).ok).toBe(false);
  });

  it("works only from the browser that asked for it, so a stranger's request never cancels yours", async () => {
    const db = await freshDb();
    const mine = await ask(db, "him@example.com", at(0));
    const theirs = await ask(db, "him@example.com", at(1)); // someone else asks for a code for the same login
    expect((await check(db, theirs.nonce, mine.code, at(2))).ok).toBe(mine.code === theirs.code);
    expect((await check(db, mine.nonce, mine.code, at(2))).ok).toBe(true);
    // Logging in ends every other open code for that login.
    expect((await check(db, theirs.nonce, theirs.code, at(2))).ok).toBe(false);
  });

  it("a stranger's wrong guesses never lock the owner out", async () => {
    const db = await freshDb();
    const theirs = await ask(db, "him@example.com", at(0));
    for (let i = 0; i < CODE_MAX_TRIES + 3; i++) await check(db, theirs.nonce, other(theirs.code), at(1));
    const mine = await ask(db, "him@example.com", at(2));
    expect((await check(db, mine.nonce, mine.code, at(3))).ok).toBe(true);
  });

  it(`dies after ${CODE_MAX_TRIES} wrong tries, even if the right one comes next`, async () => {
    const db = await freshDb();
    const { code, nonce } = await ask(db, "him@example.com");
    for (let i = 0; i < CODE_MAX_TRIES; i++) expect((await check(db, nonce, other(code))).ok).toBe(false);
    expect((await check(db, nonce, code)).ok).toBe(false);
  });

  it("a burst of guesses at the same moment still gets only 5 tries", async () => {
    const db = await freshDb();
    const { code, nonce } = await ask(db, "him@example.com");
    const guesses = Array.from({ length: 60 }, (_, i) => String((Number(code) + 1 + i) % 1_000_000).padStart(6, "0"));
    guesses.push(code); // the right one comes last in the burst
    const results = await Promise.all(guesses.map((g) => check(db, nonce, g)));
    expect(results.some((r) => r.ok)).toBe(false);
    const [row] = await db.select().from(loginCodes);
    expect(row.wrongTries).toBe(CODE_MAX_TRIES);
  });

  it("accepts the code with spaces, and a code for one person never logs in the other", async () => {
    const db = await freshDb();
    const him = await ask(db, "him@example.com");
    const her = await ask(db, "her@example.com");
    expect((await check(db, her.nonce, him.code)).ok).toBe(him.code === her.code);
    expect((await check(db, him.nonce, `${him.code.slice(0, 3)} ${him.code.slice(3)}`)).ok).toBe(true);
  });

  it(`allows ${CODES_PER_WINDOW} codes per 15 minutes and ${CODES_PER_DAY} a day, so nobody can flood a phone`, async () => {
    const db = await freshDb();
    const quo = fakeQuo();
    const send = (min: number) => requestCode(db, { send: quo.send, secret: SECRET, now: at(min) }, "him@example.com");
    const states = [];
    for (let i = 0; i < 4; i++) states.push((await send(i)).state);
    expect(states).toEqual(["sent", "sent", "sent", "too_many"]);
    expect(await send(4)).toEqual({ state: "too_many", wait: "window" });
    expect(quo.sent).toHaveLength(3);
    // 3 every 16 minutes: the day cap stops it at 10.
    const day = [];
    for (let i = 1; i <= 4; i++) for (let j = 0; j < 3; j++) day.push((await send(16 * i + j)).state);
    expect(day.filter((s) => s === "sent")).toHaveLength(CODES_PER_DAY - 3);
    expect(quo.sent).toHaveLength(CODES_PER_DAY);
    expect(await send(16 * 5)).toEqual({ state: "too_many", wait: "day" });
    expect((await send(24 * 60 + 1)).state).toBe("sent");
  });

  it("a burst of requests at the same moment still sends only 3 texts", async () => {
    const db = await freshDb();
    const quo = fakeQuo();
    const all = await Promise.all(Array.from({ length: 25 }, () => requestCode(db, { send: quo.send, secret: SECRET, now: T0 }, "him@example.com")));
    expect(all.filter((r) => r.state === "sent")).toHaveLength(CODES_PER_WINDOW);
    expect(quo.sent).toHaveLength(CODES_PER_WINDOW);
  });

  it("clearing codes (each deploy) lifts the limits", async () => {
    const db = await freshDb();
    for (let i = 0; i < CODES_PER_WINDOW; i++) await ask(db, "him@example.com", at(i));
    expect((await ask(db, "him@example.com", at(4))).r.state).toBe("too_many");
    await clearCodes(db);
    expect((await ask(db, "him@example.com", at(5))).r.state).toBe("sent");
  });

  it("a text that surely failed leaves no code and doesn't count; a slow one keeps its code", async () => {
    const db = await freshDb();
    const failing: Sender = async () => ({ state: "failed", setup: true, error: "Quo answered 401" });
    for (let i = 0; i < CODES_PER_WINDOW + 1; i++) expect((await ask(db, "him@example.com", at(0), failing)).r).toMatchObject({ state: "send_failed", setup: true });
    expect(await db.select().from(loginCodes)).toHaveLength(0);

    let slowText = "";
    const slow: Sender = async (_to, content) => {
      slowText = content;
      return { state: "failed", maybeSent: true, error: "timeout" };
    };
    const r = await requestCode(db, { send: slow, secret: SECRET, now: at(1) }, "him@example.com");
    expect(r.state).toBe("maybe_sent");
    if (r.state === "maybe_sent") expect((await check(db, r.nonce, codeIn(slowText), at(2))).ok).toBe(true);
  });

  it("test mode sends nothing and hands the code back", async () => {
    const db = await freshDb();
    const dry: Sender = async () => ({ state: "dry_run" });
    const r = await requestCode(db, { send: dry, secret: SECRET, now: at(1) }, "him@example.com");
    expect(r.state).toBe("test_mode");
    if (r.state === "test_mode") expect((await check(db, r.nonce, r.code, at(2))).ok).toBe(true);
  });

  it("refuses a code checked with a different secret, or with no pending login", async () => {
    const db = await freshDb();
    const { code, nonce } = await ask(db, "him@example.com");
    expect((await checkCode(db, { secret: SECRET + "x", now: at(1) }, nonce, code)).ok).toBe(false);
    expect((await check(db, newNonce(), code)).ok).toBe(false);
    expect((await check(db, "", code)).ok).toBe(false);
    expect((await check(db, "' or 1=1 --", code)).ok).toBe(false);
  });

  it("the setup step keeps what is on file when left empty, and never shares a number, moves a role, or makes a login without a phone", async () => {
    const db = await freshDb();
    expect(await upsertUser(db, { email: "HER@example.com", role: "coach", name: "Micah", phone: null })).toBe("updated");
    const [u] = await db.select().from(users).where(eq(users.id, 2));
    expect(u.name).toBe("Micah");
    expect(u.phone).toBe(COACH_PHONE);
    await expect(upsertUser(db, { email: "new@example.com", role: "coach", name: "N", phone: null })).rejects.toThrow(/needs a phone/);
    await expect(upsertUser(db, { email: "her@example.com", role: "coach", name: "Micah", phone: CLIENT_PHONE })).rejects.toThrow(/already belongs/);
    await expect(upsertUser(db, { email: "her@example.com", role: "client", name: null, phone: null })).rejects.toThrow(/coach's login/);
    const roles = await db.select({ role: users.role }).from(users);
    expect(roles.map((r) => r.role).sort()).toEqual(["client", "coach"]);
  });

  it("a phone alone changes that person's login phone, never onto the other's number", async () => {
    const db = await freshDb();
    expect(await setPhone(db, "client", "+19165550177")).toBe("him@example.com");
    const { r } = await ask(db, "(916) 555-0177");
    expect(r.state === "sent" && r.userId).toBe(1);
    await expect(setPhone(db, "client", COACH_PHONE)).rejects.toThrow(/coach's login/);
  });
});
