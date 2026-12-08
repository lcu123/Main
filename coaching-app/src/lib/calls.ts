import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { DB } from "./db";
import { calls, tasks, type Call, type TaskReview } from "./schema";
import { UserError, type Actor } from "./tasks";
import { setNextCall } from "./profile";
import { CALL } from "@/content/words";

export const STEP_COUNT = CALL.steps.length;

export type StepKey = (typeof CALL.steps)[number]["key"];
export function stepKey(step: number): StepKey {
  return CALL.steps[Math.min(Math.max(step, 1), STEP_COUNT) - 1].key;
}

function requireCoach(actor: Actor) {
  if (actor.role !== "coach") throw new UserError("The coach runs the weekly call. Log in as the coach.");
}

export async function openCall(db: DB): Promise<Call | null> {
  const [c] = await db.select().from(calls).where(isNull(calls.finishedAt)).orderBy(desc(calls.startedAt)).limit(1);
  return c ?? null;
}

export async function getCall(db: DB, id: number): Promise<Call> {
  const [c] = await db.select().from(calls).where(eq(calls.id, id));
  if (!c) throw new UserError("That call no longer exists.");
  return c;
}

export async function finishedCalls(db: DB): Promise<Call[]> {
  return db.select().from(calls).where(isNotNull(calls.finishedAt)).orderBy(desc(calls.startedAt));
}

/** Resumes the open call if there is one, so a refresh never starts a second. */
export async function startCall(db: DB, actor: Actor): Promise<Call> {
  requireCoach(actor);
  const open = await openCall(db);
  if (open) return open;
  const [c] = await db.insert(calls).values({}).returning();
  return c;
}

async function getOpen(db: DB, id: number): Promise<Call> {
  const c = await getCall(db, id);
  if (c.finishedAt) throw new UserError("That call is already finished.");
  return c;
}

export async function goToStep(db: DB, actor: Actor, id: number, step: number) {
  requireCoach(actor);
  await getOpen(db, id);
  const s = Math.min(Math.max(1, Math.trunc(step)), STEP_COUNT);
  await db.update(calls).set({ step: s }).where(eq(calls.id, id));
}

type CallText = "reviewNotes" | "wins" | "roadblocks" | "milestoneNotes" | "coachNotes";

export async function saveCallText(db: DB, actor: Actor, id: number, field: CallText, value: string) {
  requireCoach(actor);
  if (!["reviewNotes", "wins", "roadblocks", "milestoneNotes", "coachNotes"].includes(field)) throw new UserError("Unknown field.");
  await getOpen(db, id);
  await db.update(calls).set({ [field]: value.slice(0, 10000) }).where(eq(calls.id, id));
}

export async function saveFeeling(db: DB, actor: Actor, id: number, score: number) {
  requireCoach(actor);
  if (!Number.isInteger(score) || score < 1 || score > 10) throw new UserError("Pick a number from 1 to 10.");
  await getOpen(db, id);
  await db.update(calls).set({ feelingScore: score }).where(eq(calls.id, id));
}

/**
 * Review one of last week's tasks. The task moves at once, so the dashboard
 * matches what was said:
 *   done    -> archived (counts as completed)
 *   notDone -> back to uncommitted
 *   carry   -> stays committed for the coming week
 */
export async function reviewTask(
  db: DB,
  actor: Actor,
  id: number,
  input: { taskId: number; outcome: TaskReview["outcome"]; hours: number | null },
) {
  requireCoach(actor);
  if (!["done", "notDone", "carry"].includes(input.outcome)) throw new UserError("Pick done, not done or carry over.");
  const hours = input.hours === null || Number.isNaN(input.hours) ? null : Math.max(0, Math.min(200, input.hours));
  const call = await getOpen(db, id);
  const [t] = await db.select().from(tasks).where(eq(tasks.id, input.taskId));
  if (!t) throw new UserError("That task no longer exists.");

  if (input.outcome === "done") {
    await db
      .update(tasks)
      .set({ status: "archived", completedAt: t.completedAt ?? new Date(), hoursSpent: hours ?? t.hoursSpent })
      .where(eq(tasks.id, t.id));
  } else if (input.outcome === "notDone") {
    await db
      .update(tasks)
      .set({ status: "uncommitted", completedAt: null, committedWeek: null, committedBy: null, committedAt: null, hoursSpent: hours ?? t.hoursSpent })
      .where(eq(tasks.id, t.id));
  } else {
    await db
      .update(tasks)
      .set({ status: "committed", completedAt: null, hoursSpent: hours ?? t.hoursSpent })
      .where(eq(tasks.id, t.id));
  }

  const review = call.reviewPerTask.filter((r) => r.taskId !== t.id);
  review.push({ taskId: t.id, title: t.title, outcome: input.outcome, hours });
  await db.update(calls).set({ reviewPerTask: review }).where(eq(calls.id, id));
}

/** The tasks to review: committed before this call started (or checked off), not yet reviewed. */
export async function tasksToReview(db: DB, call: Call) {
  const rows = await db.select().from(tasks).where(inArray(tasks.status, ["committed", "done"]));
  const reviewed = new Set(call.reviewPerTask.map((r) => r.taskId));
  const committedThisCall = (t: (typeof rows)[number]) => t.committedAt !== null && t.committedAt >= call.startedAt;
  return {
    pending: rows.filter((t) => !reviewed.has(t.id) && !committedThisCall(t)),
    reviewed: call.reviewPerTask,
  };
}

/** "I commit." Records this week's committed tasks on the call. */
export async function commitWeek(db: DB, actor: Actor, id: number) {
  requireCoach(actor);
  await getOpen(db, id);
  const committed = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(inArray(tasks.status, ["committed", "done"])));
  if (!committed.length) throw new UserError("Commit at least one task first.");
  await db
    .update(calls)
    .set({ committedTaskIds: committed.map((c) => c.id), committedAt: new Date() })
    .where(eq(calls.id, id));
}

export async function finishCall(db: DB, actor: Actor, id: number, nextCallAt: Date) {
  requireCoach(actor);
  const call = await getOpen(db, id);
  if (!(nextCallAt instanceof Date) || Number.isNaN(nextCallAt.getTime())) throw new UserError("Pick the next call's date and time.");
  if (nextCallAt.getTime() < Date.now()) throw new UserError("The next call has to be in the future.");
  if (!call.committedAt) throw new UserError("Finish the Commit step first.");
  const durationMin = Math.max(1, Math.round((Date.now() - call.startedAt.getTime()) / 60000));
  await db.update(calls).set({ finishedAt: new Date(), durationMin, nextCallAt }).where(eq(calls.id, id));
  await setNextCall(db, nextCallAt);
}

/** Abandon a call started by mistake. Task moves already made stay. */
export async function discardCall(db: DB, actor: Actor, id: number) {
  requireCoach(actor);
  await db.delete(calls).where(and(eq(calls.id, id), isNull(calls.finishedAt)));
}
