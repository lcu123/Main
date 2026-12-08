import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getProfile } from "@/lib/profile";
import { openCall, stepKey, STEP_COUNT, tasksToReview } from "@/lib/calls";
import { allMilestones, openTasks } from "@/lib/tasks";
import { local, nextWeekly } from "@/lib/time";
import { CALL } from "@/content/words";
import { TaskRow } from "@/components/TaskRow";
import { AddTask } from "@/components/AddTask";
import { Milestones } from "@/components/Milestones";
import { CallTimer } from "./CallTimer";
import { StepForm, StepNav } from "./StepForm";
import { ReviewRow } from "./ReviewRow";
import { CommitRow, CommitButton } from "./CommitRow";
import { DiscardButton } from "./DiscardButton";

export const dynamic = "force-dynamic";

export default async function CallPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const user = await requireUser();
  const db = getDb();
  const call = await openCall(db);
  if (!call) redirect("/");
  const asked = Number((await searchParams).step);
  const step = asked >= 1 && asked <= STEP_COUNT ? asked : call.step;
  const key = stepKey(step);
  const S = CALL.steps[step - 1];
  const coach = user.role === "coach";

  const [p, tasks, ms, review] = await Promise.all([getProfile(db), openTasks(db), allMilestones(db), tasksToReview(db, call)]);
  const active = ms.filter((m) => m.isActive);
  const committed = tasks.filter((t) => t.status === "committed" || t.status === "done");
  const uncommitted = tasks.filter((t) => t.status === "uncommitted");
  const color = (mid: number | null) => ms.find((m) => m.id === mid)?.color;
  const next = local(nextWeekly(p.callDay, p.callTime, new Date(Date.now() + 2 * 86400000)));

  return (
    <div className="callmode">
      <header className="callbar">
        <b>Weekly call</b>
        <CallTimer startedAt={call.startedAt.toISOString()} target={CALL.targetMinutes} />
        <nav className="callsteps" aria-label="Call steps">
          {CALL.steps.map((s, i) => (
            <Link key={s.key} href={`/call?step=${i + 1}`} className={i + 1 === step ? "on" : i + 1 < call.step ? "did" : ""} aria-current={i + 1 === step ? "step" : undefined}>
              {i + 1}. {s.title}
            </Link>
          ))}
        </nav>
        <Link href="/" style={{ marginLeft: "auto", color: "#c8d0e6" }}>
          Dashboard
        </Link>
      </header>

      <main className="callbody">
        <small className="muted">
          Step {step} of {STEP_COUNT}
        </small>
        <h1>{S.title}</h1>
        <div className="script" aria-label="Coach script">
          <div className="who">{coach ? "Ask him" : "Your coach will ask"}</div>
          {S.script.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>

        {!coach && (
          <div className="empty yellow">Your coach is running this call from her screen. You can follow along here; reload to see where she is.</div>
        )}

        {coach && (
          <>
            {key === "open" && (
              <StepForm callId={call.id} step={step}>
                <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
                  <legend style={{ fontWeight: 650, marginBottom: "0.5rem" }}>Feeling about the week (1-10)</legend>
                  <div className="scale">
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                      <label key={n}>
                        <input type="radio" name="feeling" value={n} defaultChecked={call.feelingScore === n} />
                        <span>{n}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              </StepForm>
            )}

            {key === "review" && (
              <>
                {review.pending.length === 0 && review.reviewed.length === 0 && (
                  <div className="empty green">Nothing was committed last week. Go on to Wins.</div>
                )}
                <div className="stack" style={{ marginBottom: "1rem" }}>
                  {review.pending.map((t) => (
                    <ReviewRow key={t.id} callId={call.id} taskId={t.id} title={t.title} color={color(t.milestoneId)} hours={t.hoursSpent} checkedOff={t.status === "done"} />
                  ))}
                  {review.reviewed.map((r) => (
                    <ReviewRow key={r.taskId} callId={call.id} taskId={r.taskId} title={r.title} color={color(tasks.find((t) => t.id === r.taskId)?.milestoneId ?? null)} hours={r.hours} outcome={r.outcome} />
                  ))}
                </div>
                {review.pending.length > 0 && <div className="warn">{review.pending.length} still to review.</div>}
                <StepForm callId={call.id} step={step}>
                  <label htmlFor="reviewNotes">Notes</label>
                  <textarea id="reviewNotes" name="reviewNotes" defaultValue={call.reviewNotes} rows={3} />
                </StepForm>
              </>
            )}

            {key === "wins" && (
              <StepForm callId={call.id} step={step}>
                <label htmlFor="wins">His wins</label>
                <textarea id="wins" name="wins" defaultValue={call.wins} rows={5} />
              </StepForm>
            )}

            {key === "roadblocks" && (
              <StepForm callId={call.id} step={step}>
                <label htmlFor="roadblocks">Roadblocks, and what he'll do differently</label>
                <textarea id="roadblocks" name="roadblocks" defaultValue={call.roadblocks} rows={5} />
              </StepForm>
            )}

            {key === "milestones" && (
              <>
                <section className="card" style={{ marginBottom: "1rem" }}>
                  <h2>Milestones</h2>
                  <Milestones milestones={active} dropped={ms.filter((m) => !m.isActive)} canAdd={active.length < 8} />
                </section>
                <StepForm callId={call.id} step={step}>
                  <label htmlFor="milestoneNotes">Notes</label>
                  <textarea id="milestoneNotes" name="milestoneNotes" defaultValue={call.milestoneNotes} rows={3} />
                </StepForm>
              </>
            )}

            {key === "choose" && (
              <>
                <section className="card" style={{ marginBottom: "1rem" }}>
                  <h2>Committed for this week ({committed.length})</h2>
                  {committed.length > CALL.maxTasksBeforeWarning && <div className="warn">{CALL.tooMany}</div>}
                  {committed.length === 0 ? (
                    <div className="empty yellow">Nothing yet. Commit tasks from the list below.</div>
                  ) : (
                    <div className="tasklist">
                      {committed.map((t) => (
                        <TaskRow key={t.id} task={t} milestones={ms} role="coach" />
                      ))}
                    </div>
                  )}
                </section>
                <section className="card" style={{ marginBottom: "1rem" }}>
                  <h2>Uncommitted, highest leverage first</h2>
                  <AddTask milestones={active} />
                  <div className="tasklist">
                    {uncommitted.map((t) => (
                      <TaskRow key={t.id} task={t} milestones={ms} role="coach" />
                    ))}
                  </div>
                </section>
                <StepNav callId={call.id} step={step} />
              </>
            )}

            {key === "commit" && (
              <>
                {committed.length > CALL.maxTasksBeforeWarning && <div className="warn">{CALL.tooMany}</div>}
                {committed.length === 0 ? (
                  <div className="empty yellow">No tasks committed yet. Go back a step and pick some.</div>
                ) : (
                  <div className="stack" style={{ marginBottom: "1rem" }}>
                    {committed.map((t) => (
                      <CommitRow key={t.id} id={t.id} title={t.title} color={color(t.milestoneId)} plannedHours={t.plannedHours} whenPlanned={t.whenPlanned} />
                    ))}
                  </div>
                )}
                <CommitButton callId={call.id} committedAt={call.committedAt?.toISOString() ?? null} disabled={committed.length === 0} label={CALL.commitButton} />
                <StepNav callId={call.id} step={step} />
              </>
            )}

            {key === "close" && (
              <StepForm callId={call.id} step={step} finish>
                <label>Next call</label>
                <div className="row">
                  <input type="date" name="nextDate" defaultValue={next.toISODate() ?? ""} aria-label="Next call date" style={{ flex: "1 1 160px" }} />
                  <input type="time" name="nextTime" defaultValue={next.toFormat("HH:mm")} aria-label="Next call time" style={{ flex: "1 1 140px" }} />
                </div>
                <small className="muted">Check-in texts: change them in Settings if this week is different.</small>
                <label htmlFor="coachNotes">Your private notes on this call</label>
                <textarea id="coachNotes" name="coachNotes" defaultValue={call.coachNotes} rows={4} />
              </StepForm>
            )}

            <div style={{ marginTop: "2.5rem", textAlign: "right" }}>
              <DiscardButton callId={call.id} />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
