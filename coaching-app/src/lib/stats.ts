import { and, gte, inArray, isNotNull } from "drizzle-orm";
import type { DB } from "./db";
import { calls, tasks, type TaskType } from "./schema";
import { local, weekStart } from "./time";

export type WeekPoint = { label: string; start: string; tasksCompleted: number; hours: number };

/** Committed tasks completed per week (Mon-Sun, local) and the hours they took. */
export async function weeklySuccess(db: DB, weeks = 4, now = new Date()): Promise<WeekPoint[]> {
  const first = weekStart(now).minus({ weeks: weeks - 1 });
  const rows = await db
    .select({ completedAt: tasks.completedAt, hours: tasks.hoursSpent, committedWeek: tasks.committedWeek })
    .from(tasks)
    .where(and(inArray(tasks.status, ["done", "archived"]), isNotNull(tasks.completedAt), gte(tasks.completedAt, first.toJSDate())));
  const points: WeekPoint[] = [];
  for (let i = 0; i < weeks; i++) {
    const s = first.plus({ weeks: i });
    points.push({ label: s.toFormat("LLL d"), start: s.toISODate()!, tasksCompleted: 0, hours: 0 });
  }
  for (const r of rows) {
    if (!r.completedAt || !r.committedWeek) continue; // only committed work counts
    const idx = Math.floor(local(r.completedAt).diff(first, "weeks").weeks);
    if (idx < 0 || idx >= weeks) continue;
    points[idx].tasksCompleted += 1;
    points[idx].hours += r.hours ?? 0;
  }
  for (const p of points) p.hours = Math.round(p.hours * 10) / 10;
  return points;
}

export type Stats = {
  weeks: WeekPoint[];
  committedFinishedPct: number | null;
  reviewedCount: number;
  callStreak: number;
  totalCalls: number;
  byType: Record<TaskType, number>;
  avgFeeling: number | null;
};

export async function stats(db: DB, now = new Date()): Promise<Stats> {
  const weeks = await weeklySuccess(db, 8, now);
  const done = await db.select().from(calls).where(isNotNull(calls.finishedAt));

  let reviewed = 0;
  let finished = 0;
  for (const c of done) {
    for (const r of c.reviewPerTask) {
      reviewed++;
      if (r.outcome === "done") finished++;
    }
  }

  // Streak: weeks in a row, ending this week or last, with a finished call.
  const callWeeks = new Set(done.map((c) => weekStart(c.startedAt).toISODate()));
  let streak = 0;
  let w = weekStart(now);
  if (!callWeeks.has(w.toISODate())) w = w.minus({ weeks: 1 });
  while (callWeeks.has(w.toISODate())) {
    streak++;
    w = w.minus({ weeks: 1 });
  }

  const completed = await db
    .select({ type: tasks.type })
    .from(tasks)
    .where(and(inArray(tasks.status, ["done", "archived"]), isNotNull(tasks.committedWeek)));
  const byType: Record<TaskType, number> = { highLeverage: 0, selfCare: 0, orgDelegation: 0, habit: 0, none: 0, unset: 0 };
  for (const t of completed) byType[t.type] = (byType[t.type] ?? 0) + 1;

  const feelings = done.map((c) => c.feelingScore).filter((f): f is number => typeof f === "number");
  return {
    weeks,
    committedFinishedPct: reviewed ? Math.round((finished / reviewed) * 100) : null,
    reviewedCount: reviewed,
    callStreak: streak,
    totalCalls: done.length,
    byType,
    avgFeeling: feelings.length ? Math.round((feelings.reduce((a, b) => a + b, 0) / feelings.length) * 10) / 10 : null,
  };
}
