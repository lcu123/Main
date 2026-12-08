import Link from "next/link";
import { desc } from "drizzle-orm";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getProfile } from "@/lib/profile";
import { allMilestones, archivedTasks, openTasks } from "@/lib/tasks";
import { openCall } from "@/lib/calls";
import { stats, weeklySuccess } from "@/lib/stats";
import { listCheckIns, unseenCount } from "@/lib/checkins";
import { files, type Role } from "@/lib/schema";
import { longWhen } from "@/lib/time";
import { DASHBOARD, TASK_TYPES, type TypedTaskType } from "@/content/words";
import { startCallAction } from "../actions";
import { Countdown } from "@/components/Countdown";
import { WeekChart } from "@/components/WeekChart";
import { TaskRow } from "@/components/TaskRow";
import { AddTask } from "@/components/AddTask";
import { Milestones } from "@/components/Milestones";
import { Tip } from "@/components/Tip";
import { CheckInItem } from "@/components/CheckInItem";
import { FilesPanel } from "@/components/FilesPanel";
import { textsLive } from "@/lib/quo";

const TABS = [
  ["schedule", "Schedule"],
  ["archive", "Archive"],
  ["stats", "Stats"],
  ["checkins", "Check-ins"],
  ["files", "Files"],
] as const;
type Tab = (typeof TABS)[number][0];

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ tab?: string; m?: string; done?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const tab: Tab = (TABS.find(([k]) => k === sp.tab)?.[0] ?? "schedule") as Tab;
  const db = getDb();
  const [p, call, unseen] = await Promise.all([getProfile(db), openCall(db), unseenCount(db)]);
  const role = user.role;

  return (
    <main className="page">
      {sp.done === "call" && <div className="empty green" style={{ marginBottom: "1rem" }}>Call saved. Nice work, see you next week.</div>}
      <section className="banner" aria-label="Next weekly call">
        <div className="when">
          {call ? "Your weekly call is in progress" : "Your next weekly call is"}
          <strong>{call ? "Pick up where you left off" : p.nextCallAt ? longWhen(p.nextCallAt) : "Not scheduled yet"}</strong>
        </div>
        {!call && p.nextCallAt && <Countdown to={p.nextCallAt.toISOString()} />}
        {role === "coach" ? (
          <form action={startCallAction}>
            <button className="btn">{call ? "Resume weekly call" : "Start weekly call"}</button>
          </form>
        ) : (
          <span style={{ opacity: 0.85, fontSize: "0.9rem" }}>{call ? "Your coach has the call open." : "Your coach starts the call."}</span>
        )}
      </section>

      <nav className="tabs" aria-label="Dashboard">
        {TABS.map(([k, label]) => (
          <Link key={k} href={k === "schedule" ? "/" : `/?tab=${k}`} className={tab === k ? "on" : ""} aria-current={tab === k ? "page" : undefined}>
            {label}
            {k === "checkins" && role === "coach" && unseen > 0 && <span className="badge">{unseen}</span>}
          </Link>
        ))}
      </nav>

      {tab === "schedule" && <ScheduleTab role={role} />}
      {tab === "archive" && <ArchiveTab role={role} m={sp.m} />}
      {tab === "stats" && <StatsTab />}
      {tab === "checkins" && <CheckInsTab role={role} />}
      {tab === "files" && <FilesTab />}
    </main>
  );
}

async function ScheduleTab({ role }: { role: Role }) {
  const db = getDb();
  const [tasks, ms, weeks] = await Promise.all([openTasks(db), allMilestones(db), weeklySuccess(db, 4)]);
  const active = ms.filter((m) => m.isActive);
  const dropped = ms.filter((m) => !m.isActive);
  const committed = tasks.filter((t) => t.status === "committed" || (t.status === "done" && t.committedWeek));
  const uncommitted = tasks.filter((t) => t.status === "uncommitted" || (t.status === "done" && !t.committedWeek));
  const D = DASHBOARD;
  return (
    <div className="grid2">
      <div className="stack">
        <section className="card">
          <div className="card-head">
            <h2>{D.successThisMonth.title}</h2>
            <Tip text={D.successThisMonth.tip} />
          </div>
          <WeekChart data={weeks} />
        </section>
        <section className="card">
          <div className="card-head">
            <h2>
              {D.committed.title} <small className="muted">({committed.length})</small>
            </h2>
            <Tip text={D.committed.tip} />
          </div>
          {committed.length === 0 ? (
            <div className="empty yellow">{D.committed.empty}</div>
          ) : (
            <div className="tasklist">
              {committed.map((t) => (
                <TaskRow key={t.id} task={t} milestones={ms} role={role} />
              ))}
            </div>
          )}
        </section>
        <section className="card">
          <div className="card-head">
            <h2>
              {D.uncommitted.title} <small className="muted">({uncommitted.length})</small>
            </h2>
            <Tip text={D.uncommitted.tip} />
          </div>
          <AddTask milestones={active} />
          {uncommitted.length === 0 ? (
            <div className="empty green">{D.uncommitted.empty}</div>
          ) : (
            <div className="tasklist">
              {uncommitted.map((t) => (
                <TaskRow key={t.id} task={t} milestones={ms} role={role} />
              ))}
            </div>
          )}
        </section>
      </div>
      <section className="card">
        <div className="card-head">
          <h2>{D.milestones.title}</h2>
          <Tip text={D.milestones.tip} />
        </div>
        {active.length === 0 && <div className="empty yellow">{D.milestones.empty}</div>}
        <Milestones milestones={active} dropped={dropped} canAdd={active.length < 8} />
      </section>
    </div>
  );
}

async function ArchiveTab({ role, m }: { role: Role; m?: string }) {
  const db = getDb();
  const mid = m ? Number(m) : undefined;
  const [rows, ms] = await Promise.all([archivedTasks(db, mid), allMilestones(db)]);
  return (
    <section className="card">
      <div className="card-head">
        <h2>Archive</h2>
      </div>
      <div className="row" style={{ marginBottom: "0.75rem" }}>
        <Link href="/?tab=archive" className={`btn small ${mid ? "outline" : ""}`}>
          All
        </Link>
        {ms.map((x) => (
          <Link key={x.id} href={`/?tab=archive&m=${x.id}`} className={`btn small ${mid === x.id ? "" : "outline"}`} style={{ borderColor: x.color }}>
            {x.title}
          </Link>
        ))}
      </div>
      {rows.length === 0 ? (
        <div className="empty green">{DASHBOARD.archiveEmpty}</div>
      ) : (
        <div className="tasklist">
          {rows.map((t) => (
            <TaskRow key={t.id} task={t} milestones={ms} role={role} showCommit={false} />
          ))}
        </div>
      )}
    </section>
  );
}

async function StatsTab() {
  const s = await stats(getDb());
  const total = Object.values(s.byType).reduce((a, b) => a + b, 0);
  const last = s.weeks.slice(-4);
  const perWeek = last.reduce((a, w) => a + w.tasksCompleted, 0) / last.length;
  const hoursWeek = last.reduce((a, w) => a + w.hours, 0) / last.length;
  return (
    <>
      <div className="statgrid">
        <div className="stat">
          <b>{perWeek.toFixed(1)}</b>
          <span>Tasks done per week (last 4)</span>
        </div>
        <div className="stat">
          <b>{hoursWeek.toFixed(1)}h</b>
          <span>Hours per week (last 4)</span>
        </div>
        <div className="stat">
          <b>{s.committedFinishedPct === null ? "–" : `${s.committedFinishedPct}%`}</b>
          <span>Committed tasks finished ({s.reviewedCount} reviewed)</span>
        </div>
        <div className="stat">
          <b>{s.callStreak}</b>
          <span>Weekly call streak ({s.totalCalls} {s.totalCalls === 1 ? "call" : "calls"} in all)</span>
        </div>
        <div className="stat">
          <b>{s.avgFeeling === null ? "–" : s.avgFeeling}</b>
          <span>Average &ldquo;how did the week feel&rdquo; (1-10)</span>
        </div>
      </div>
      <div className="grid2">
        <section className="card">
          <h2>Last 8 weeks</h2>
          <WeekChart data={s.weeks} />
        </section>
        <section className="card">
          <h2>Finished tasks by type</h2>
          <p className="muted" style={{ fontSize: "0.85rem" }}>Committed tasks he finished, all time.</p>
          <table className="simple">
            <tbody>
              {(Object.keys(TASK_TYPES) as TypedTaskType[]).map((k) => (
                <tr key={k}>
                  <td>
                    {TASK_TYPES[k].icon} {TASK_TYPES[k].name}
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <b>{s.byType[k] ?? 0}</b>
                  </td>
                </tr>
              ))}
              <tr>
                <td className="muted">No type yet</td>
                <td style={{ textAlign: "right" }}>{s.byType.unset ?? 0}</td>
              </tr>
              <tr>
                <td>
                  <b>All finished</b>
                </td>
                <td style={{ textAlign: "right" }}>
                  <b>{total}</b>
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}

async function CheckInsTab({ role }: { role: Role }) {
  const rows = await listCheckIns(getDb());
  const live = textsLive();
  return (
    <section className="card">
      <div className="card-head">
        <h2>Check-ins</h2>
        <Tip text="Texts the app sent and what came back. Replies: 1 = not started, 2 = working on it, 3 = done (marks the task done)." />
      </div>
      {!live && <div className="warn">Texts are in test mode: nothing is really sent. Set TEXTS_MODE=live to send.</div>}
      {rows.length === 0 ? (
        <div className="empty green">{DASHBOARD.checkInsEmpty}</div>
      ) : (
        <div className="feed">
          {rows.map(({ c, taskTitle }) => (
            <CheckInItem
              key={c.id}
              role={role}
              item={{
                id: c.id,
                kind: c.kind,
                state: c.state,
                sentAt: c.sentAt?.toISOString() ?? null,
                messageText: c.messageText,
                error: c.error,
                replyText: c.replyText,
                repliedAt: c.repliedAt?.toISOString() ?? null,
                parsedStatus: c.parsedStatus,
                seenByCoach: c.seenByCoach,
                coachNote: c.coachNote,
                taskTitle,
              }}
            />
          ))}
        </div>
      )}
    </section>
  );
}

async function FilesTab() {
  const rows = await getDb()
    .select({ id: files.id, name: files.name, size: files.size, addedAt: files.addedAt })
    .from(files)
    .orderBy(desc(files.addedAt));
  return <FilesPanel files={rows.map((f) => ({ ...f, addedAt: f.addedAt.toISOString() }))} />;
}
