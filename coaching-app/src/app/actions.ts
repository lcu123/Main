"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { clearPendingLogin, codeSecret, currentUser, endSession, pendingLogin, setPendingLogin, startSession } from "@/lib/session";
import { checkCode, newNonce, requestCode } from "@/lib/users";
import { quoSend, textsLive } from "@/lib/quo";
import { files, type CheckInSlot, type CoachAlert, type TaskReview, type TaskType } from "@/lib/schema";
import * as T from "@/lib/tasks";
import * as P from "@/lib/profile";
import * as C from "@/lib/calls";
import { markSeen } from "@/lib/checkins";
import { atLocal, ymd } from "@/lib/time";

export type Result = { error?: string; ok?: string };

async function actor(): Promise<T.Actor> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return { id: u.id, role: u.role };
}

/** Runs a change, turns fixable mistakes into a message, and refreshes every page. */
async function run(fn: (a: T.Actor) => Promise<unknown>, ok?: string): Promise<Result> {
  const a = await actor();
  try {
    await fn(a);
  } catch (e) {
    if (e instanceof T.UserError) return { error: e.message };
    throw e;
  }
  revalidatePath("/", "layout");
  return ok ? { ok } : {};
}

const num = (v: FormDataEntryValue | null): number | null => {
  if (v === null || String(v).trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// ------------------------------------------------------------------ login

export type LoginState = { step: "who" | "code"; error?: string; note?: string };

/**
 * Test mode (TEXTS_MODE not "live") writes login codes to the server log instead of texting them.
 * That is never allowed on the live site unless LOGIN_CODES_IN_LOG=1 (for a local test only).
 */
function codesMayGoToLog(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.LOGIN_CODES_IN_LOG === "1";
}

/**
 * Step 1: find the login by email or mobile and text a code to its own phone.
 * The answer is the same whether or not a login matched, so the form can't be used to find out
 * which emails and numbers have one.
 */
export async function sendCodeAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  if (!textsLive() && !codesMayGoToLog()) {
    console.error("Login refused: TEXTS_MODE is not live, so login codes can't be texted.");
    return { step: "who", error: "Login texts are switched off on the server (TEXTS_MODE). Set it to live on Railway." };
  }
  const who = String(form.get("who") ?? "");
  const r = await requestCode(getDb(), { send: quoSend, secret: codeSecret() }, who);
  switch (r.state) {
    case "not_found":
    case "no_phone":
      if (r.state === "no_phone") console.error("Login code asked for a login with no phone on file.");
      await setPendingLogin(newNonce());
      return { step: "code" };
    case "too_many":
      return {
        step: "who",
        error:
          r.wait === "window"
            ? "Too many codes asked for. Wait 15 minutes and try again."
            : "Too many codes asked for today. Try again tomorrow, or redeploy the app on Railway to reset it.",
      };
    case "send_failed":
      console.error("Login code text failed:", r.error);
      return {
        step: "who",
        error: r.setup
          ? "The login text can't be sent: Quo refused it. Check QUO_API_KEY and QUO_FROM_NUMBER on Railway."
          : "The text didn't go through. Try again in a minute.",
      };
    case "maybe_sent":
      console.error("Login code text: Quo did not answer in time.");
      await setPendingLogin(r.nonce);
      return { step: "code", note: "The text is slow. If it comes, enter the code. If not, tap Start again in a minute." };
    case "test_mode":
      console.log(`[test mode, not texted] login code for user ${r.userId}: ${r.code}`);
      await setPendingLogin(r.nonce);
      return { step: "code", note: "Test mode: no text was sent. The code is in the server log." };
    case "sent":
      await setPendingLogin(r.nonce);
      return { step: "code" };
  }
}

/** Step 2: check the code and log in. */
export async function checkCodeAction(prev: LoginState, form: FormData): Promise<LoginState> {
  const nonce = await pendingLogin();
  if (!nonce) return { step: "who", error: "That code has run out. Send a new one." };
  const r = await checkCode(getDb(), { secret: codeSecret() }, nonce, String(form.get("code") ?? ""));
  if (!r.ok) return { step: "code", note: prev.note, error: r.error };
  await clearPendingLogin();
  await startSession(r.user.id);
  redirect("/");
}

/** One action for the login form: "send" texts a code, "check" logs in, "back" starts again. */
export async function loginStepAction(prev: LoginState, form: FormData): Promise<LoginState> {
  const go = String(form.get("go") ?? "");
  if (go === "check") return checkCodeAction(prev, form);
  if (go === "back") {
    await clearPendingLogin();
    return { step: "who" };
  }
  return sendCodeAction(prev, form);
}

export async function logoutAction() {
  await endSession();
  redirect("/login");
}

// ------------------------------------------------------------------ tasks

export async function addTaskAction(title: string, milestoneId: number | null) {
  return run((a) => T.addTask(getDb(), a, { title, milestoneId }));
}
export async function setTypeAction(id: number, type: TaskType) {
  return run((a) => T.setType(getDb(), a, id, type));
}
export async function saveLeverageAction(id: number, answers: number[]) {
  return run((a) => T.saveLeverage(getDb(), a, id, answers));
}
export async function addStepAction(id: number, title: string) {
  return run((a) => T.addStep(getDb(), a, id, title));
}
export async function toggleStepAction(id: number, stepId: string) {
  return run((a) => T.toggleStep(getDb(), a, id, stepId));
}
export async function removeStepAction(id: number, stepId: string) {
  return run((a) => T.removeStep(getDb(), a, id, stepId));
}
export async function updateTaskAction(
  id: number,
  input: { title: string; milestoneId: number | null; hoursSpent: number | null; coachNote?: string },
) {
  return run((a) => T.updateTask(getDb(), a, id, a.role === "coach" ? input : { ...input, coachNote: undefined }));
}
export async function checkOffAction(id: number) {
  return run((a) => T.checkOff(getDb(), a, id));
}
export async function archiveTaskAction(id: number) {
  return run((a) => T.archiveTask(getDb(), a, id));
}
export async function deleteTaskAction(id: number) {
  return run((a) => T.deleteTask(getDb(), a, id));
}
export async function setHoursAction(id: number, hours: number | null) {
  return run((a) => T.setHours(getDb(), a, id, hours));
}
export async function commitTaskAction(id: number, plannedHours: number | null, whenPlanned: string) {
  return run(async (a) => {
    const db = getDb();
    const open = await C.openCall(db);
    await T.commitTask(db, a, id, { week: ymd(open?.startedAt ?? new Date()), plannedHours, whenPlanned });
  });
}
export async function uncommitTaskAction(id: number) {
  return run((a) => T.uncommitTask(getDb(), a, id));
}
export async function setCoachNoteAction(id: number, note: string) {
  return run((a) => T.setCoachNote(getDb(), a, id, note));
}

// ------------------------------------------------------------------ milestones

export async function addMilestoneAction(title: string) {
  return run((a) => T.addMilestone(getDb(), a, title));
}
export async function updateMilestoneAction(id: number, title: string, color: string) {
  return run((a) => T.updateMilestone(getDb(), a, id, { title, color }));
}
export async function setMilestoneActiveAction(id: number, isActive: boolean) {
  return run((a) => T.setMilestoneActive(getDb(), a, id, isActive));
}
export async function deleteMilestoneAction(id: number) {
  return run((a) => T.deleteMilestone(getDb(), a, id));
}

// ------------------------------------------------------------------ onboarding

const STEP_FIELD: Record<number, P.AnswerField> = {
  3: "whatIDo",
  4: "bigGoal12mo",
  5: "opportunities",
  6: "blockers",
  7: "outsideAmbitions",
};

/** Saves the step's answer (if it has one) and moves to `go`. */
export async function onboardingStepAction(step: number, form: FormData) {
  const a = await actor();
  const db = getDb();
  const field = STEP_FIELD[step];
  if (field) await P.saveAnswer(db, a, field, String(form.get("answer") ?? ""));
  const go = Math.max(1, Math.min(9, Number(form.get("go")) || step));
  await P.setOnboardingStep(db, go);
  revalidatePath("/", "layout");
  redirect(`/onboarding?step=${go}`);
}

function readSlots(form: FormData): CheckInSlot[] {
  const days = form.getAll("ciDay").map(Number);
  const times = form.getAll("ciTime").map(String);
  return days.map((day, i) => ({ day, time: times[i] ?? "" })).filter((s) => s.day && s.time);
}

export async function onboardingScheduleAction(_prev: Result, form: FormData): Promise<Result> {
  const a = await actor();
  const db = getDb();
  try {
    await P.saveSchedule(db, a, {
      callDay: Number(form.get("callDay")),
      callTime: String(form.get("callTime") ?? ""),
      checkInSchedule: readSlots(form),
    });
  } catch (e) {
    if (e instanceof T.UserError) return { error: e.message };
    throw e;
  }
  const go = Number(form.get("go")) || 9;
  await P.setOnboardingStep(db, go);
  revalidatePath("/", "layout");
  redirect(`/onboarding?step=${go}`);
}

export async function finishOnboardingAction(_prev: Result, form: FormData): Promise<Result> {
  const r = await run((a) => P.finishOnboarding(getDb(), a, form.get("agree") === "on"));
  if (r.error) return r;
  redirect("/");
}

export async function saveCoachNotesAction(_prev: Result, form: FormData): Promise<Result> {
  return run((a) => P.saveCoachNotes(getDb(), a, String(form.get("notes") ?? "")), "Notes saved.");
}

export async function saveAnswerAction(field: P.AnswerField, value: string) {
  return run((a) => P.saveAnswer(getDb(), a, field, value));
}

// ------------------------------------------------------------------ settings

export async function saveSettingsAction(_prev: Result, form: FormData): Promise<Result> {
  return run(
    (a) =>
      P.saveSchedule(getDb(), a, {
        callDay: Number(form.get("callDay")),
        callTime: String(form.get("callTime") ?? ""),
          checkInSchedule: readSlots(form),
        reminderTime: String(form.get("reminderTime") ?? "18:00"),
        coachAlert: String(form.get("coachAlert") ?? "email") as CoachAlert,
        textsPaused: form.get("textsPaused") === "on",
      }),
    "Saved.",
  );
}

// ------------------------------------------------------------------ weekly call

export async function startCallAction() {
  const a = await actor();
  if (a.role !== "coach") redirect("/call");
  await C.startCall(getDb(), a);
  revalidatePath("/", "layout");
  redirect("/call");
}

/** Saves the fields on one call step, then goes to `go`. */
export async function callStepAction(callId: number, step: number, _prev: Result, form: FormData): Promise<Result> {
  const a = await actor();
  const db = getDb();
  const go = Number(form.get("go")) || step;
  try {
    const key = C.stepKey(step);
    if (key === "open" && form.get("feeling")) await C.saveFeeling(db, a, callId, Number(form.get("feeling")));
    if (key === "review") await C.saveCallText(db, a, callId, "reviewNotes", String(form.get("reviewNotes") ?? ""));
    if (key === "wins") await C.saveCallText(db, a, callId, "wins", String(form.get("wins") ?? ""));
    if (key === "roadblocks") await C.saveCallText(db, a, callId, "roadblocks", String(form.get("roadblocks") ?? ""));
    if (key === "milestones") await C.saveCallText(db, a, callId, "milestoneNotes", String(form.get("milestoneNotes") ?? ""));
    if (key === "commit" && go > step) {
      const call = await C.getCall(db, callId);
      if (!call.committedAt) throw new T.UserError("Press \"I commit.\" first.");
    }
    if (key === "close") {
      await C.saveCallText(db, a, callId, "coachNotes", String(form.get("coachNotes") ?? ""));
      if (form.get("finish")) {
        const date = String(form.get("nextDate") ?? "");
        const time = String(form.get("nextTime") ?? "");
        let when: Date;
        try {
          when = atLocal(date, time);
        } catch {
          throw new T.UserError("Pick the next call's date and time.");
        }
        await C.finishCall(db, a, callId, when);
        revalidatePath("/", "layout");
        redirect("/?done=call");
      }
    }
    await C.goToStep(db, a, callId, go);
  } catch (e) {
    if (e instanceof T.UserError) return { error: e.message };
    throw e;
  }
  revalidatePath("/", "layout");
  redirect(`/call`);
}

export async function reviewTaskAction(callId: number, taskId: number, outcome: TaskReview["outcome"], hours: number | null) {
  return run((a) => C.reviewTask(getDb(), a, callId, { taskId, outcome, hours }));
}

export async function commitWeekAction(callId: number) {
  return run((a) => C.commitWeek(getDb(), a, callId));
}

export async function discardCallAction(callId: number) {
  await run((a) => C.discardCall(getDb(), a, callId));
  redirect("/");
}

// ------------------------------------------------------------------ check-ins

export async function markSeenAction(id: number, note?: string) {
  return run((a) => markSeen(getDb(), a, id, note));
}

// ------------------------------------------------------------------ files

const MAX_FILE = 4 * 1024 * 1024;

export async function uploadFileAction(_prev: Result, form: FormData): Promise<Result> {
  const a = await actor();
  const f = form.get("file");
  if (!(f instanceof File) || !f.size) return { error: "Pick a file first." };
  if (f.size > MAX_FILE) return { error: "Files can be up to 4 MB." };
  const name = f.name.replace(/[\\/\r\n"]/g, "_").slice(0, 200) || "file";
  await getDb()
    .insert(files)
    .values({ name, mime: f.type || "application/octet-stream", size: f.size, data: Buffer.from(await f.arrayBuffer()), addedBy: a.id });
  revalidatePath("/", "layout");
  return { ok: `Uploaded ${name}.` };
}

export async function deleteFileAction(id: number) {
  return run(async () => {
    await getDb().delete(files).where(eq(files.id, id));
  });
}

export async function setNextCallAction(_prev: Result, form: FormData): Promise<Result> {
  return run(async () => {
    let when: Date;
    try {
      when = atLocal(String(form.get("nextDate") ?? ""), String(form.get("nextTime") ?? ""));
    } catch {
      throw new T.UserError("Pick a date and time.");
    }
    if (when.getTime() <= Date.now()) throw new T.UserError("Pick a time in the future.");
    await P.setNextCall(getDb(), when);
  }, "Next call moved.");
}
