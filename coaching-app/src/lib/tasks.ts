import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type { DB } from "./db";
import { milestones, tasks, type Role, type Step, type Task, type TaskType } from "./schema";
import { leveragePct } from "./leverage";
import { MILESTONE_COLORS } from "@/content/words";

export type Actor = { id: number; role: Role };

/** A mistake the person can fix; its message is shown on screen. */
export class UserError extends Error {}

const TYPES: TaskType[] = ["highLeverage", "selfCare", "orgDelegation", "habit", "none", "unset"];

function requireCoach(actor: Actor) {
  if (actor.role !== "coach") throw new UserError("Only the coach can do that.");
}

async function getTask(db: DB, id: number): Promise<Task> {
  const [t] = await db.select().from(tasks).where(eq(tasks.id, id));
  if (!t) throw new UserError("That task no longer exists.");
  return t;
}

function cleanTitle(title: string): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (!t) throw new UserError("Give the task a title.");
  if (t.length > 300) throw new UserError("Keep the title under 300 characters.");
  return t;
}

function cleanHours(h: number | null | undefined): number | null {
  if (h === null || h === undefined || Number.isNaN(h)) return null;
  if (h < 0 || h > 200) throw new UserError("Hours must be between 0 and 200.");
  return Math.round(h * 4) / 4;
}

async function checkMilestone(db: DB, milestoneId: number | null): Promise<number | null> {
  if (milestoneId === null) return null;
  const [m] = await db.select({ id: milestones.id }).from(milestones).where(eq(milestones.id, milestoneId));
  if (!m) throw new UserError("That milestone no longer exists.");
  return m.id;
}

// ------------------------------------------------------------------ reads

export async function openTasks(db: DB): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(ne(tasks.status, "archived"))
    .orderBy(sql`${tasks.leveragePct} desc nulls last`, asc(tasks.createdAt));
}

export async function archivedTasks(db: DB, milestoneId?: number | null): Promise<Task[]> {
  const where =
    milestoneId === undefined
      ? eq(tasks.status, "archived")
      : and(eq(tasks.status, "archived"), milestoneId === null ? isNull(tasks.milestoneId) : eq(tasks.milestoneId, milestoneId));
  return db.select().from(tasks).where(where).orderBy(desc(tasks.completedAt));
}

/** Committed this week: still committed, or checked off but not yet reviewed on a call. */
export async function thisWeeksTasks(db: DB): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(inArray(tasks.status, ["committed", "done"]))
    .orderBy(sql`${tasks.leveragePct} desc nulls last`, asc(tasks.createdAt));
}

// ------------------------------------------------------------------ writes

export async function addTask(db: DB, _actor: Actor, input: { title: string; milestoneId: number | null }) {
  const [t] = await db
    .insert(tasks)
    .values({ title: cleanTitle(input.title), milestoneId: await checkMilestone(db, input.milestoneId) })
    .returning();
  return t;
}

export async function setType(db: DB, _actor: Actor, id: number, type: TaskType) {
  if (!TYPES.includes(type)) throw new UserError("Unknown task type.");
  await getTask(db, id);
  // Leverage scores only mean something on High Leverage tasks.
  const clear = type !== "highLeverage" ? { leverageAnswers: null, leveragePct: null } : {};
  await db.update(tasks).set({ type, ...clear }).where(eq(tasks.id, id));
}

export async function saveLeverage(db: DB, _actor: Actor, id: number, answers: number[]) {
  let pct: number;
  try {
    pct = leveragePct(answers);
  } catch (e) {
    throw new UserError((e as Error).message);
  }
  await getTask(db, id);
  await db
    .update(tasks)
    .set({ type: "highLeverage", leverageAnswers: answers, leveragePct: pct })
    .where(eq(tasks.id, id));
  return pct;
}

export async function addStep(db: DB, _actor: Actor, id: number, title: string) {
  const t = await getTask(db, id);
  const step: Step = { id: crypto.randomUUID(), title: cleanTitle(title), done: false };
  await db.update(tasks).set({ steps: [...t.steps, step] }).where(eq(tasks.id, id));
}

export async function toggleStep(db: DB, _actor: Actor, id: number, stepId: string) {
  const t = await getTask(db, id);
  const steps = t.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done } : s));
  await db.update(tasks).set({ steps }).where(eq(tasks.id, id));
}

export async function removeStep(db: DB, _actor: Actor, id: number, stepId: string) {
  const t = await getTask(db, id);
  await db.update(tasks).set({ steps: t.steps.filter((s) => s.id !== stepId) }).where(eq(tasks.id, id));
}

export async function updateTask(
  db: DB,
  actor: Actor,
  id: number,
  input: { title: string; milestoneId: number | null; hoursSpent: number | null; coachNote?: string },
) {
  await getTask(db, id);
  const set: Partial<Task> = {
    title: cleanTitle(input.title),
    milestoneId: await checkMilestone(db, input.milestoneId),
    hoursSpent: cleanHours(input.hoursSpent),
  };
  if (input.coachNote !== undefined) {
    requireCoach(actor);
    set.coachNote = input.coachNote.trim().slice(0, 2000);
  }
  await db.update(tasks).set(set).where(eq(tasks.id, id));
}

export async function setCoachNote(db: DB, actor: Actor, id: number, note: string) {
  requireCoach(actor);
  await getTask(db, id);
  await db.update(tasks).set({ coachNote: note.trim().slice(0, 2000) }).where(eq(tasks.id, id));
}

/** "Check off as done" toggles; un-checking puts it back where it was. */
export async function checkOff(db: DB, _actor: Actor, id: number) {
  const t = await getTask(db, id);
  if (t.status === "archived") return;
  if (t.status === "done") {
    await db
      .update(tasks)
      .set({ status: t.committedWeek ? "committed" : "uncommitted", completedAt: null })
      .where(eq(tasks.id, id));
  } else {
    await db.update(tasks).set({ status: "done", completedAt: new Date() }).where(eq(tasks.id, id));
  }
}

/** "Completed! Send to archive" */
export async function archiveTask(db: DB, _actor: Actor, id: number) {
  const t = await getTask(db, id);
  await db
    .update(tasks)
    .set({ status: "archived", completedAt: t.completedAt ?? new Date() })
    .where(eq(tasks.id, id));
}

export async function deleteTask(db: DB, _actor: Actor, id: number) {
  await db.delete(tasks).where(eq(tasks.id, id));
}

export async function setHours(db: DB, _actor: Actor, id: number, hoursSpent: number | null) {
  await getTask(db, id);
  await db.update(tasks).set({ hoursSpent: cleanHours(hoursSpent) }).where(eq(tasks.id, id));
}

/** Coach only. `week` is the YYYY-MM-DD of the call. */
export async function commitTask(
  db: DB,
  actor: Actor,
  id: number,
  input: { week: string; plannedHours: number | null; whenPlanned: string },
) {
  requireCoach(actor);
  const t = await getTask(db, id);
  if (t.status === "archived") throw new UserError("That task is already archived.");
  await db
    .update(tasks)
    .set({
      status: t.status === "done" ? "done" : "committed",
      committedWeek: input.week,
      committedBy: actor.id,
      committedAt: new Date(),
      plannedHours: cleanHours(input.plannedHours),
      whenPlanned: input.whenPlanned.trim().slice(0, 200),
    })
    .where(eq(tasks.id, id));
}

export async function uncommitTask(db: DB, actor: Actor, id: number) {
  requireCoach(actor);
  const t = await getTask(db, id);
  if (t.status === "archived") return;
  await db
    .update(tasks)
    .set({
      status: t.status === "done" ? "done" : "uncommitted",
      committedWeek: null,
      committedBy: null,
      committedAt: null,
    })
    .where(eq(tasks.id, id));
}

// ------------------------------------------------------------------ milestones

export async function activeMilestones(db: DB) {
  return db.select().from(milestones).where(eq(milestones.isActive, true)).orderBy(asc(milestones.order), asc(milestones.id));
}

export async function allMilestones(db: DB) {
  return db.select().from(milestones).orderBy(asc(milestones.order), asc(milestones.id));
}

export async function addMilestone(db: DB, _actor: Actor, title: string) {
  const all = await allMilestones(db);
  const active = all.filter((m) => m.isActive);
  if (active.length >= 8) throw new UserError("That's a lot of milestones. If everything is a priority, nothing is.");
  const used = new Set(active.map((m) => m.color));
  const color = MILESTONE_COLORS.find((c) => !used.has(c.hex))?.hex ?? MILESTONE_COLORS[all.length % MILESTONE_COLORS.length].hex;
  const order = all.reduce((mx, m) => Math.max(mx, m.order), 0) + 1;
  const [m] = await db.insert(milestones).values({ title: cleanTitle(title), color, order }).returning();
  return m;
}

export async function updateMilestone(db: DB, _actor: Actor, id: number, input: { title: string; color: string }) {
  if (!MILESTONE_COLORS.some((c) => c.hex === input.color)) throw new UserError("Pick one of the colors.");
  const res = await db
    .update(milestones)
    .set({ title: cleanTitle(input.title), color: input.color })
    .where(eq(milestones.id, id))
    .returning({ id: milestones.id });
  if (!res.length) throw new UserError("That milestone no longer exists.");
}

/** Dropping keeps its tasks and their history; it just leaves the list. */
export async function setMilestoneActive(db: DB, _actor: Actor, id: number, isActive: boolean) {
  await db.update(milestones).set({ isActive }).where(eq(milestones.id, id));
}

/** Only for onboarding, before any task uses it. Otherwise it is dropped instead. */
export async function deleteMilestone(db: DB, actor: Actor, id: number) {
  const [used] = await db.select({ id: tasks.id }).from(tasks).where(eq(tasks.milestoneId, id)).limit(1);
  if (used) return setMilestoneActive(db, actor, id, false);
  await db.delete(milestones).where(eq(milestones.id, id));
}
