import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getProfile, formatPhone } from "@/lib/profile";
import { users } from "@/lib/schema";
import { local } from "@/lib/time";
import { SettingsForm } from "./SettingsForm";
import { NextCallForm } from "./NextCallForm";
import { textsLive } from "@/lib/quo";

export default async function SettingsPage() {
  const user = await requireUser();
  const db = getDb();
  const p = await getProfile(db);
  const [client] = await db.select().from(users).where(eq(users.role, "client"));
  const next = p.nextCallAt ? local(p.nextCallAt) : null;
  return (
    <main className="narrow">
      <h1>Settings</h1>
      <div className="stack">
        <section className="card">
          <h2>Weekly call and texts</h2>
          <SettingsForm
            callDay={p.callDay}
            callTime={p.callTime}
            phone={formatPhone(client?.phone)}
            slots={p.checkInSchedule}
            reminderTime={p.reminderTime}
            coachAlert={p.coachAlert}
            textsPaused={p.textsPaused}
            live={textsLive()}
          />
        </section>
        <section className="card">
          <h2>Move just the next call</h2>
          <p className="muted">For a one-off change. The regular day and time stay the same.</p>
          <NextCallForm date={next?.toISODate() ?? ""} time={next?.toFormat("HH:mm") ?? p.callTime} />
        </section>
        <section className="card">
          <h2>Your login</h2>
          <p className="muted">
            Signed in as {user.email}. Login codes are texted to {user.phone ? formatPhone(user.phone) : "no number yet"}.
          </p>
        </section>
      </div>
    </main>
  );
}
