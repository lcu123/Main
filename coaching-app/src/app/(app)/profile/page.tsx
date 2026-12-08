import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getProfile, type AnswerField } from "@/lib/profile";
import { finishedCalls } from "@/lib/calls";
import { ONBOARDING } from "@/content/words";
import { longWhen } from "@/lib/time";
import { AnswerBox } from "./AnswerBox";
import { CoachNotes } from "./CoachNotes";

const Q: [AnswerField, string][] = [
  ["whatIDo", ONBOARDING.whatIDo.title],
  ["bigGoal12mo", ONBOARDING.bigGoal.title],
  ["opportunities", ONBOARDING.opportunities.title],
  ["blockers", ONBOARDING.blockers.title],
  ["outsideAmbitions", ONBOARDING.outside.title],
];

export default async function ProfilePage() {
  const user = await requireUser();
  const db = getDb();
  const [p, calls] = await Promise.all([getProfile(db), finishedCalls(db)]);
  return (
    <main className="narrow">
      <h1>{user.role === "coach" ? "Client profile" : "My profile"}</h1>
      <p className="muted">The planning questionnaire answers. Either of you can update them as things change.</p>
      {user.role === "coach" && (
        <section className="card" style={{ marginBottom: "1rem" }}>
          <h2>Coach notes</h2>
          <p className="muted">Only you see these.</p>
          <CoachNotes initial={p.coachNotes} />
        </section>
      )}
      <div className="stack">
        {Q.map(([field, title]) => (
          <section className="card" key={field}>
            <h2 style={{ fontSize: "1.1rem" }}>{title}</h2>
            <AnswerBox field={field} initial={p[field]} />
          </section>
        ))}
      </div>
      <section className="card" style={{ marginTop: "1rem" }}>
        <h2>Past calls</h2>
        {calls.length === 0 ? (
          <div className="empty yellow">No calls yet.</div>
        ) : (
          <table className="simple">
            <tbody>
              {calls.map((c) => (
                <tr key={c.id}>
                  <td>
                    <b>{longWhen(c.startedAt)}</b>
                    <div className="muted" style={{ fontSize: "0.85rem" }}>
                      {c.durationMin ?? "?"} min · {c.reviewPerTask.filter((r) => r.outcome === "done").length}/{c.reviewPerTask.length} done · {c.committedTaskIds.length} committed
                      {c.feelingScore ? ` · felt ${c.feelingScore}/10` : ""}
                    </div>
                    {c.wins && <div style={{ fontSize: "0.9rem", whiteSpace: "pre-wrap" }}>🏆 {c.wins}</div>}
                    {user.role === "coach" && c.coachNotes && (
                      <div className="muted" style={{ fontSize: "0.85rem", whiteSpace: "pre-wrap" }}>
                        Notes: {c.coachNotes}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
