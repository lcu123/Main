import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { DateTime } from "luxon";
import { freshDb, client, coach } from "./helpers";
import { leveragePct } from "../src/lib/leverage";
import {
  addMilestone,
  addStep,
  addTask,
  archiveTask,
  checkOff,
  commitTask,
  deleteMilestone,
  openTasks,
  saveLeverage,
  setType,
  toggleStep,
  uncommitTask,
  updateMilestone,
  UserError,
} from "../src/lib/tasks";
import { tasks } from "../src/lib/schema";
import { finishOnboarding, getProfile, saveAnswer, saveSchedule, toE164 } from "../src/lib/profile";
import { commitWeek, finishCall, reviewTask, saveFeeling, startCall, tasksToReview } from "../src/lib/calls";
import { stats, weeklySuccess } from "../src/lib/stats";
import { nextWeekly, local, longWhen } from "../src/lib/time";

describe("leverage score", () => {
  it("is the sum over 30, as a whole percent", () => {
    expect(leveragePct([3, 3, 3, 3, 3, 3])).toBe(60);
    expect(leveragePct([5, 5, 5, 5, 5, 5])).toBe(100);
    expect(leveragePct([1, 1, 1, 1, 1, 1])).toBe(20);
    expect(leveragePct([5, 4, 3, 2, 1, 5])).toBe(67);
  });
  it("refuses anything but six answers from 1 to 5", () => {
    expect(() => leveragePct([3, 3, 3])).toThrow();
    expect(() => leveragePct([0, 3, 3, 3, 3, 3])).toThrow();
    expect(() => leveragePct([6, 3, 3, 3, 3, 3])).toThrow();
    expect(() => leveragePct([2.5, 3, 3, 3, 3, 3])).toThrow();
  });
});

describe("time", () => {
  it("finds the next weekly slot in Pacific time, never the current minute", () => {
    // Monday Dec 14 2026, 6:00 Pacific = 14:00 UTC
    const sundayNight = new Date("2026-12-14T02:00:00Z"); // Sun Dec 13, 6pm Pacific
    expect(nextWeekly(1, "06:00", sundayNight).toISOString()).toBe("2026-12-14T14:00:00.000Z");
    const exactly = new Date("2026-12-14T14:00:00Z");
    expect(nextWeekly(1, "06:00", exactly).toISOString()).toBe("2026-12-21T14:00:00.000Z");
    expect(longWhen(new Date("2026-12-14T14:00:00Z"))).toBe("Monday, December 14th at 6:00 am");
  });
  it("reads US phone numbers", () => {
    expect(toE164("916-555-0100")).toBe("+19165550100");
    expect(toE164("(916) 555 0100")).toBe("+19165550100");
    expect(toE164("+1 916 555 0100")).toBe("+19165550100");
    expect(toE164("555-0100")).toBeNull();
  });
});

describe("tasks", () => {
  it("scores a High Leverage task and sorts by it", async () => {
    const db = await freshDb();
    const m = await addMilestone(db, client, "Hire a general manager");
    const a = await addTask(db, client, { title: "Write the GM job post", milestoneId: m.id });
    const b = await addTask(db, client, { title: "Call 10 D2D recruits", milestoneId: m.id });
    expect(await saveLeverage(db, client, b.id, [5, 5, 4, 4, 5, 5])).toBe(93);
    await saveLeverage(db, client, a.id, [3, 3, 3, 3, 3, 3]);
    const list = await openTasks(db);
    expect(list.map((t) => t.title)).toEqual(["Call 10 D2D recruits", "Write the GM job post"]);
    expect(list[0].type).toBe("highLeverage");

    // Switching type away from High Leverage drops the score.
    await setType(db, client, a.id, "selfCare");
    const [t] = await db.select().from(tasks).where(eq(tasks.id, a.id));
    expect(t.leveragePct).toBeNull();
    expect(t.type).toBe("selfCare");
  });

  it("only the coach can commit", async () => {
    const db = await freshDb();
    const t = await addTask(db, client, { title: "Post 25 ads", milestoneId: null });
    await expect(commitTask(db, client, t.id, { week: "2026-12-14", plannedHours: 2, whenPlanned: "Tue 9am" })).rejects.toThrow(UserError);
    await commitTask(db, coach, t.id, { week: "2026-12-14", plannedHours: 2, whenPlanned: "Tue 9am" });
    const [c] = await db.select().from(tasks).where(eq(tasks.id, t.id));
    expect(c.status).toBe("committed");
    expect(c.committedBy).toBe(coach.id);
    await uncommitTask(db, coach, t.id);
    const [u] = await db.select().from(tasks).where(eq(tasks.id, t.id));
    expect(u.status).toBe("uncommitted");
  });

  it("checking off toggles back to where the task was", async () => {
    const db = await freshDb();
    const t = await addTask(db, client, { title: "Do it", milestoneId: null });
    await commitTask(db, coach, t.id, { week: "2026-12-14", plannedHours: null, whenPlanned: "" });
    await checkOff(db, client, t.id);
    expect((await db.select().from(tasks).where(eq(tasks.id, t.id)))[0].status).toBe("done");
    await checkOff(db, client, t.id);
    expect((await db.select().from(tasks).where(eq(tasks.id, t.id)))[0].status).toBe("committed");
    await archiveTask(db, client, t.id);
    const [a] = await db.select().from(tasks).where(eq(tasks.id, t.id));
    expect(a.status).toBe("archived");
    expect(a.completedAt).not.toBeNull();
  });

  it("keeps implementation steps", async () => {
    const db = await freshDb();
    const t = await addTask(db, client, { title: "Hire SEO person", milestoneId: null });
    await addStep(db, client, t.id, "Write the post");
    await addStep(db, client, t.id, "Post on Indeed");
    const [x] = await db.select().from(tasks).where(eq(tasks.id, t.id));
    await toggleStep(db, client, t.id, x.steps[0].id);
    const [y] = await db.select().from(tasks).where(eq(tasks.id, t.id));
    expect(y.steps.map((s) => [s.title, s.done])).toEqual([
      ["Write the post", true],
      ["Post on Indeed", false],
    ]);
  });

  it("gives each milestone its own color and refuses colors not on the list", async () => {
    const db = await freshDb();
    const a = await addMilestone(db, client, "One");
    const b = await addMilestone(db, client, "Two");
    expect(a.color).not.toBe(b.color);
    await expect(updateMilestone(db, client, a.id, { title: "One", color: "#000000" })).rejects.toThrow(UserError);
    // A milestone with tasks is dropped, not deleted, so history stays.
    await addTask(db, client, { title: "x", milestoneId: b.id });
    await deleteMilestone(db, client, b.id);
    const t = await openTasks(db);
    expect(t[0].milestoneId).toBe(b.id);
  });
});

describe("onboarding", () => {
  it("saves answers, schedule and the agreement", async () => {
    const db = await freshDb();
    await saveAnswer(db, client, "bigGoal12mo", "  Add 6 trucks in Sacramento  ");
    await saveSchedule(db, client, {
      callDay: 1,
      callTime: "6:00",
      clientPhone: "(916) 555-0100",
      checkInSchedule: [
        { day: 5, time: "12:00" },
        { day: 3, time: "12:00" },
        { day: 3, time: "12:00" },
      ],
    });
    await expect(finishOnboarding(db, client, false)).rejects.toThrow(UserError);
    await finishOnboarding(db, client, true);
    const p = await getProfile(db);
    expect(p.bigGoal12mo).toBe("Add 6 trucks in Sacramento");
    expect(p.callTime).toBe("06:00");
    expect(p.checkInSchedule).toEqual([
      { day: 3, time: "12:00" },
      { day: 5, time: "12:00" },
    ]);
    expect(p.agreedAt).not.toBeNull();
    expect(local(p.nextCallAt!).weekday).toBe(1);
  });

  it("schedules texts at any hour, day or night", async () => {
    const db = await freshDb();
    await saveSchedule(db, client, {
      callDay: 1,
      callTime: "06:00",
      clientPhone: "9165550100",
      checkInSchedule: [{ day: 3, time: "21:00" }, { day: 4, time: "02:30" }],
      reminderTime: "22:00",
    });
    const p = await getProfile(db);
    expect(p.checkInSchedule).toEqual([
      { day: 3, time: "21:00" },
      { day: 4, time: "02:30" },
    ]);
  });
});

describe("weekly call", () => {
  it("reviews last week, commits this week and sets the next call", async () => {
    const db = await freshDb();
    const lastWeek = await addTask(db, client, { title: "Old task", milestoneId: null });
    const dropped = await addTask(db, client, { title: "Dropped", milestoneId: null });
    await commitTask(db, coach, lastWeek.id, { week: "2026-12-07", plannedHours: 3, whenPlanned: "" });
    await commitTask(db, coach, dropped.id, { week: "2026-12-07", plannedHours: 1, whenPlanned: "" });

    await expect(startCall(db, client)).rejects.toThrow(UserError);
    const call = await startCall(db, coach);
    expect((await startCall(db, coach)).id).toBe(call.id); // resumes, no second call

    await saveFeeling(db, coach, call.id, 7);
    const { pending } = await tasksToReview(db, call);
    expect(pending.map((t) => t.title).sort()).toEqual(["Dropped", "Old task"]);
    await reviewTask(db, coach, call.id, { taskId: lastWeek.id, outcome: "done", hours: 2.5 });
    await reviewTask(db, coach, call.id, { taskId: dropped.id, outcome: "notDone", hours: null });

    const [archived] = await db.select().from(tasks).where(eq(tasks.id, lastWeek.id));
    expect(archived.status).toBe("archived");
    expect(archived.hoursSpent).toBe(2.5);
    const [back] = await db.select().from(tasks).where(eq(tasks.id, dropped.id));
    expect(back.status).toBe("uncommitted");

    await expect(commitWeek(db, coach, call.id)).rejects.toThrow(/at least one/);
    const fresh = await addTask(db, client, { title: "New task", milestoneId: null });
    await commitTask(db, coach, fresh.id, { week: "2026-12-14", plannedHours: 2, whenPlanned: "Wed 7am" });
    await commitWeek(db, coach, call.id);

    await expect(finishCall(db, coach, call.id, new Date(Date.now() - 1000))).rejects.toThrow(UserError);
    const next = new Date(Date.now() + 7 * 86400_000);
    await finishCall(db, coach, call.id, next);
    const p = await getProfile(db);
    expect(p.nextCallAt!.getTime()).toBe(next.getTime());

    const s = await stats(db);
    expect(s.totalCalls).toBe(1);
    expect(s.committedFinishedPct).toBe(50);
    expect(s.callStreak).toBe(1);
  });
});

describe("success chart", () => {
  it("counts committed tasks completed per week and their hours", async () => {
    const db = await freshDb();
    const now = DateTime.fromISO("2026-12-16T12:00:00", { zone: "America/Los_Angeles" }).toJSDate(); // Wed
    const mk = async (title: string, completed: string, hours: number, committed = true) => {
      const t = await addTask(db, client, { title, milestoneId: null });
      await db
        .update(tasks)
        .set({
          status: "archived",
          completedAt: DateTime.fromISO(completed, { zone: "America/Los_Angeles" }).toJSDate(),
          hoursSpent: hours,
          committedWeek: committed ? "2026-12-07" : null,
        })
        .where(eq(tasks.id, t.id));
    };
    await mk("this week", "2026-12-15T09:00:00", 2);
    await mk("this week too", "2026-12-14T00:30:00", 1.5);
    await mk("last week", "2026-12-13T23:30:00", 3); // Sunday night belongs to last week
    await mk("never committed", "2026-12-15T09:00:00", 9, false);
    await mk("too old", "2026-11-01T09:00:00", 4);
    const w = await weeklySuccess(db, 4, now);
    expect(w.map((p) => p.tasksCompleted)).toEqual([0, 0, 1, 2]);
    expect(w.map((p) => p.hours)).toEqual([0, 0, 3, 3.5]);
  });
});
