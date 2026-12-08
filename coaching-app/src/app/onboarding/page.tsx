import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getProfile, formatPhone } from "@/lib/profile";
import { activeMilestones } from "@/lib/tasks";
import { users } from "@/lib/schema";
import { eq } from "drizzle-orm";
import { onboardingStepAction } from "../actions";
import { ONBOARDING, APP_NAME } from "@/content/words";
import { Logo } from "@/components/Logo";
import { ProjectList } from "./ProjectList";
import { ScheduleForm } from "./ScheduleForm";
import { AgreeForm } from "./AgreeForm";

const TOTAL = 9;

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  await requireUser();
  const db = getDb();
  const p = await getProfile(db);
  if (p.agreedAt) redirect("/");
  const step = Math.max(1, Math.min(TOTAL, Number((await searchParams).step) || p.onboardingStep));
  const pct = Math.round((step / TOTAL) * 100);

  return (
    <main className="wizard">
      <div className="row" style={{ marginBottom: "1rem" }}>
        <Logo /> <b>{APP_NAME}</b>
      </div>
      <div className="wizbar" aria-label={`Step ${step} of ${TOTAL}`}>
        <b>
          {step} / {TOTAL}
        </b>
        <div className="bar">
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="card">{await Step({ step, p })}</div>
    </main>
  );
}

function Nav({ step, next = "Next", back = true }: { step: number; next?: string; back?: boolean }) {
  // Next comes first in the page so Enter moves forward; CSS order puts Back on the left.
  return (
    <div className="wizfoot">
      <button className="btn" name="go" value={step + 1} style={{ order: 2 }}>
        {next}
      </button>
      {back && step > 1 ? (
        <button className="btn outline" name="go" value={step - 1} formNoValidate style={{ order: 1 }}>
          Back
        </button>
      ) : (
        <span style={{ order: 1 }} />
      )}
    </div>
  );
}

function Points({ items }: { items: [string, string][] }) {
  return (
    <ol className="points">
      {items.map(([a, b]) => (
        <li key={a}>
          <div>
            <b>{a}</b> {b}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Question({
  q,
  value,
}: {
  q: { label: string; title: string; prompt: string; bullets?: string[]; example: string };
  value: string;
}) {
  return (
    <>
      <small>{q.label}</small>
      <h1>{q.title}</h1>
      <p>{q.prompt}</p>
      {q.bullets && (
        <ul>
          {q.bullets.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      <div className="example">
        <b>Example:</b> {q.example}
      </div>
      <label htmlFor="answer" className="sr-only">
        Your answer
      </label>
      <textarea id="answer" name="answer" defaultValue={value} rows={6} />
    </>
  );
}

async function Step({ step, p }: { step: number; p: Awaited<ReturnType<typeof getProfile>> }) {
  const action = onboardingStepAction.bind(null, step);
  const O = ONBOARDING;
  switch (step) {
    case 1:
      return (
        <form action={action}>
          <h1>{O.welcome.title}</h1>
          <p>{O.welcome.intro}</p>
          <Points items={O.welcome.points} />
          <p>
            <b>{O.welcome.footer}</b>
          </p>
          <Nav step={step} next={O.welcome.button} back={false} />
        </form>
      );
    case 2:
      return (
        <form action={action}>
          <h1>{O.expect.title}</h1>
          <Points items={O.expect.points} />
          <Nav step={step} next={O.expect.button} />
        </form>
      );
    case 3:
      return (
        <form action={action}>
          <Question q={{ ...O.whatIDo }} value={p.whatIDo} />
          <Nav step={step} />
        </form>
      );
    case 4: {
      const ms = await activeMilestones(getDb());
      return (
        <>
          <form action={action} id="goalform">
            <small>{O.bigGoal.label}</small>
            <h1>{O.bigGoal.title}</h1>
            <p>{O.bigGoal.prompt}</p>
            <div className="example">
              <b>Example:</b> {O.bigGoal.example}
            </div>
            <label htmlFor="answer" className="sr-only">
              Your 12-month goal
            </label>
            <textarea id="answer" name="answer" defaultValue={p.bigGoal12mo} rows={3} />
          </form>
          <h2 style={{ marginTop: "1.5rem" }}>{O.bigGoal.winsTitle}</h2>
          <p>{O.bigGoal.winsPrompt}</p>
          <ul>
            {O.bigGoal.winsRules.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <details className="example">
            <summary>
              <b>Examples</b>
            </summary>
            <ul>
              {O.bigGoal.winsExamples.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </details>
          <ProjectList milestones={ms} />
          <div className="wizfoot">
            <button className="btn outline" form="goalform" name="go" value={3} formNoValidate>
              Back
            </button>
            <button className="btn" form="goalform" name="go" value={5} disabled={ms.length === 0} title={ms.length ? "" : "Add at least one project"}>
              Next
            </button>
          </div>
        </>
      );
    }
    case 5:
      return (
        <form action={action}>
          <Question q={O.opportunities} value={p.opportunities} />
          <Nav step={step} />
        </form>
      );
    case 6:
      return (
        <form action={action}>
          <Question q={O.blockers} value={p.blockers} />
          <Nav step={step} />
        </form>
      );
    case 7:
      return (
        <form action={action}>
          <Question q={O.outside} value={p.outsideAmbitions} />
          <Nav step={step} />
        </form>
      );
    case 8: {
      const [client] = await getDb().select().from(users).where(eq(users.role, "client"));
      return (
        <ScheduleForm
          callDay={p.callDay}
          callTime={p.callTime}
          phone={formatPhone(client?.phone)}
          slots={p.checkInSchedule}
        />
      );
    }
    default:
      return (
        <>
          <h1>{O.agreements.title}</h1>
          <Points items={O.agreements.points} />
          <AgreeForm />
          <p style={{ marginTop: "1rem" }}>
            <Link href="/onboarding?step=8">Back</Link>
          </p>
        </>
      );
  }
}
