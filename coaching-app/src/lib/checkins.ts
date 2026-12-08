import { and, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { DB } from "./db";
import { checkIns, inboundMessages, tasks, users, type CheckIn, type ParsedStatus, type User } from "./schema";
import { getProfile } from "./profile";
import type { Inbound, Sender } from "./quo";
import type { Emailer } from "./notify";
import { UserError, type Actor } from "./tasks";
import { atLocal, isWakingHours, local, parseHm, shortWhen, ymd } from "./time";
import {
  APP_NAME,
  CHECKIN_TEXTS_NO_TASK,
  CHECKIN_TEXTS_WITH_TASK,
  COACH_ALERT_TEXT,
  FOLLOWUP_TEXT,
  REMINDER_TEXT,
} from "@/content/words";

export type Deps = { send: Sender; email: Emailer; now?: Date };

/** A scheduled check-in still goes out if a tick was missed, but not once it's this stale. */
const LATE_LIMIT_MIN = 120;
const FOLLOW_UP_AFTER_H = 4;
const FOLLOW_UP_GIVE_UP_H = 12;
/** A reply belongs to the last text the app sent, if it went out this recently. */
const REPLY_WINDOW_H = 48;

async function people(db: DB): Promise<{ client: User | null; coach: User | null }> {
  const rows = await db.select().from(users);
  return { client: rows.find((u) => u.role === "client") ?? null, coach: rows.find((u) => u.role === "coach") ?? null };
}

/** The only numbers this app may ever text: the client, and the coach for reply alerts. */
async function guardedSend(db: DB, deps: Deps, to: string, content: string) {
  const { client, coach } = await people(db);
  const allowed = [client?.phone, coach?.phone].filter(Boolean);
  if (!allowed.includes(to)) return { state: "failed" as const, error: "Refused: that number is not the client or the coach." };
  return deps.send(to, content);
}

/** Sends a claimed row's text and records what happened. */
async function sendRow(db: DB, deps: Deps, row: CheckIn, to: string) {
  const r = await guardedSend(db, deps, to, row.messageText);
  await db
    .update(checkIns)
    .set({
      state: r.state,
      sentAt: deps.now ?? new Date(),
      quoMessageId: r.state === "sent" ? r.id : null,
      error: r.state === "failed" ? r.error : null,
    })
    .where(eq(checkIns.id, row.id));
  return r.state;
}

async function topCommittedTask(db: DB) {
  const [t] = await db
    .select()
    .from(tasks)
    .where(eq(tasks.status, "committed"))
    .orderBy(sql`${tasks.leveragePct} desc nulls last`, tasks.createdAt)
    .limit(1);
  return t ?? null;
}

function fill(template: string, vars: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");
}

export type TickAction = { kind: string; slotKey?: string; state: string };

/**
 * Run every few minutes (Vercel Cron). Safe to run twice at once or twice in a row:
 * each text is claimed with a unique slot key before it is sent.
 */
export async function tick(db: DB, deps: Deps): Promise<TickAction[]> {
  const now = deps.now ?? new Date();
  const done: TickAction[] = [];
  const p = await getProfile(db);
  const { client } = await people(db);
  if (!client?.phone || p.textsPaused || !p.agreedAt) return done;
  if (!isWakingHours(now)) return done;

  const today = ymd(now);
  const weekday = local(now).weekday;

  // 1. Scheduled check-ins.
  for (const slot of p.checkInSchedule) {
    if (slot.day !== weekday) continue;
    const due = atLocal(today, slot.time);
    const lateMin = (now.getTime() - due.getTime()) / 60000;
    if (lateMin < 0 || lateMin > LATE_LIMIT_MIN) continue;
    const slotKey = `checkin:${today}:${slot.time}`;

    const task = await topCommittedTask(db);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(checkIns).where(eq(checkIns.kind, "checkin"));
    const text = task
      ? fill(CHECKIN_TEXTS_WITH_TASK[n % CHECKIN_TEXTS_WITH_TASK.length], { task: task.title })
      : CHECKIN_TEXTS_NO_TASK[n % CHECKIN_TEXTS_NO_TASK.length];

    const [row] = await db
      .insert(checkIns)
      .values({ kind: "checkin", slotKey, state: "sending", messageText: text, taskId: task?.id ?? null })
      .onConflictDoNothing()
      .returning();
    if (!row) continue; // already sent (or being sent) by another run
    done.push({ kind: "checkin", slotKey, state: await sendRow(db, deps, row, client.phone) });
  }

  // 2. One gentle follow-up when a check-in got no reply.
  const followUpCutoff = new Date(now.getTime() - FOLLOW_UP_AFTER_H * 3600_000);
  const giveUp = new Date(now.getTime() - FOLLOW_UP_GIVE_UP_H * 3600_000);
  const waiting = await db
    .select()
    .from(checkIns)
    .where(
      and(
        eq(checkIns.kind, "checkin"),
        inArray(checkIns.state, ["sent", "dry_run"]),
        isNull(checkIns.replyText),
        isNull(checkIns.followUpState),
        lte(checkIns.sentAt, followUpCutoff),
      ),
    );
  for (const c of waiting) {
    if (c.sentAt && c.sentAt < giveUp) {
      await db.update(checkIns).set({ followUpState: "skipped" }).where(and(eq(checkIns.id, c.id), isNull(checkIns.followUpState)));
      continue;
    }
    const claimed = await db
      .update(checkIns)
      .set({ followUpState: "claimed" })
      .where(and(eq(checkIns.id, c.id), isNull(checkIns.followUpState)))
      .returning({ id: checkIns.id });
    if (!claimed.length) continue;
    const [row] = await db
      .insert(checkIns)
      .values({ kind: "followup", slotKey: `followup:${c.id}`, state: "sending", messageText: FOLLOWUP_TEXT, taskId: c.taskId, followUpOf: c.id })
      .onConflictDoNothing()
      .returning();
    if (!row) continue;
    const state = await sendRow(db, deps, row, client.phone);
    await db.update(checkIns).set({ followUpState: "sent" }).where(eq(checkIns.id, c.id));
    done.push({ kind: "followup", slotKey: row.slotKey ?? undefined, state });
  }

  // 3. The day before the weekly call.
  if (p.nextCallAt && p.nextCallAt > now) {
    const callDay = local(p.nextCallAt).startOf("day");
    const isTomorrow = local(now).startOf("day").plus({ days: 1 }).equals(callDay);
    const [h, m] = parseHm(p.reminderTime);
    const nowLocal = local(now);
    const pastReminderTime = nowLocal.hour > h || (nowLocal.hour === h && nowLocal.minute >= m);
    if (isTomorrow && pastReminderTime) {
      const slotKey = `reminder:${ymd(p.nextCallAt)}`;
      const [row] = await db
        .insert(checkIns)
        .values({ kind: "reminder", slotKey, state: "sending", messageText: fill(REMINDER_TEXT, { when: shortWhen(p.nextCallAt) }) })
        .onConflictDoNothing()
        .returning();
      if (row) done.push({ kind: "reminder", slotKey, state: await sendRow(db, deps, row, client.phone) });
    }
  }

  return done;
}

// ------------------------------------------------------------------ replies

/** "3", "3 - finished it", "2: stuck on X" -> status + note. Anything else is just a note. */
export function parseReply(text: string): { status: ParsedStatus; note: string } {
  const m = /^\s*([123])(?![0-9])\s*[-:.,)]?\s*([\s\S]*)$/.exec(text);
  if (!m) return { status: null, note: text.trim() };
  const status = ({ "1": "notStarted", "2": "inProgress", "3": "done" } as const)[m[1] as "1" | "2" | "3"];
  return { status, note: m[2].trim() };
}

export type InboundResult =
  | { result: "ignored"; reason: string }
  | { result: "duplicate" }
  | { result: "logged"; checkInId: number; markedDone: boolean };

export async function handleInbound(db: DB, msg: Inbound, deps: Deps): Promise<InboundResult> {
  const now = deps.now ?? new Date();
  const { client, coach } = await people(db);
  if (!client?.phone || msg.from !== client.phone) return { result: "ignored", reason: "not from the client" };

  const fresh = await db.insert(inboundMessages).values({ id: msg.id }).onConflictDoNothing().returning();
  if (!fresh.length) return { result: "duplicate" };

  const text = msg.text.trim().slice(0, 2000);
  const since = new Date(now.getTime() - REPLY_WINDOW_H * 3600_000);
  const [last] = await db
    .select()
    .from(checkIns)
    .where(and(inArray(checkIns.kind, ["checkin", "followup", "reminder"]), inArray(checkIns.state, ["sent", "dry_run"]), gte(checkIns.sentAt, since)))
    .orderBy(desc(checkIns.sentAt))
    .limit(1);

  let target: CheckIn | null = last ?? null;
  if (target?.kind === "followup" && target.followUpOf) {
    const [root] = await db.select().from(checkIns).where(eq(checkIns.id, target.followUpOf));
    target = root ?? target;
  }

  const { status } = parseReply(text);
  let checkInId: number;
  let markedDone = false;

  if (target) {
    const stamp = local(now).toFormat("ccc h:mm a");
    const replyText = target.replyText ? `${target.replyText}\n[${stamp}] ${text}` : text;
    const parsedStatus = target.taskId ? (status ?? target.parsedStatus) : null;
    await db
      .update(checkIns)
      .set({ replyText, repliedAt: now, parsedStatus, seenByCoach: false })
      .where(eq(checkIns.id, target.id));
    checkInId = target.id;
    if (target.taskId && status === "done") {
      const r = await db
        .update(tasks)
        .set({ status: "done", completedAt: now })
        .where(and(eq(tasks.id, target.taskId), eq(tasks.status, "committed")))
        .returning({ id: tasks.id });
      markedDone = r.length > 0;
    }
  } else {
    const [row] = await db
      .insert(checkIns)
      .values({ kind: "inbound", state: "received", replyText: text, repliedAt: now })
      .returning();
    checkInId = row.id;
  }

  await alertCoach(db, deps, coach, text, target?.messageText ?? null);
  return { result: "logged", checkInId, markedDone };
}

async function alertCoach(db: DB, deps: Deps, coach: User | null, reply: string, askedText: string | null) {
  if (!coach) return;
  const p = await getProfile(db);
  if (p.coachAlert === "email") {
    const body = askedText ? `The app asked:\n${askedText}\n\nHe replied:\n${reply}\n` : `He texted:\n${reply}\n`;
    const base = process.env.APP_URL ? `\nSee every check-in: ${process.env.APP_URL.replace(/\/$/, "")}/?tab=checkins\n` : "";
    await deps.email(coach.email, `${APP_NAME}: he replied to his check-in`, body + base);
  } else if (p.coachAlert === "text" && coach.phone) {
    await guardedSend(db, deps, coach.phone, fill(COACH_ALERT_TEXT, { reply: reply.slice(0, 300) }));
  }
}

// ------------------------------------------------------------------ coach

export async function listCheckIns(db: DB, limit = 200) {
  return db
    .select({ c: checkIns, taskTitle: tasks.title })
    .from(checkIns)
    .leftJoin(tasks, eq(tasks.id, checkIns.taskId))
    .orderBy(sql`coalesce(${checkIns.repliedAt}, ${checkIns.sentAt}) desc nulls last`, desc(checkIns.id))
    .limit(limit);
}

export async function markSeen(db: DB, actor: Actor, id: number, note?: string) {
  if (actor.role !== "coach") throw new UserError("Only the coach can do that.");
  await db
    .update(checkIns)
    .set({ seenByCoach: true, ...(note !== undefined ? { coachNote: note.trim().slice(0, 2000) } : {}) })
    .where(eq(checkIns.id, id));
}

export async function unseenCount(db: DB) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(checkIns)
    .where(and(eq(checkIns.seenByCoach, false), sql`${checkIns.replyText} is not null`));
  return n;
}
