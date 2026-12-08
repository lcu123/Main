"use client";
import { useActionState } from "react";
import type { CheckInSlot, CoachAlert } from "@/lib/schema";
import { saveSettingsAction, type Result } from "@/app/actions";
import { DAY_NAMES } from "@/lib/time";
import { SlotsEditor } from "@/components/SlotsEditor";

export function SettingsForm(props: {
  callDay: number;
  callTime: string;
  phone: string;
  slots: CheckInSlot[];
  reminderTime: string;
  coachAlert: CoachAlert;
  textsPaused: boolean;
  live: boolean;
}) {
  const [state, action, pending] = useActionState<Result, FormData>(saveSettingsAction, {});
  return (
    <form action={action}>
      <label>Regular call</label>
      <div className="row">
        <select name="callDay" defaultValue={props.callDay} aria-label="Call day" style={{ flex: "1 1 160px" }}>
          {DAY_NAMES.slice(1).map((d, i) => (
            <option key={d} value={i + 1}>
              {d}
            </option>
          ))}
        </select>
        <input type="time" name="callTime" defaultValue={props.callTime} aria-label="Call time" required style={{ flex: "1 1 140px" }} />
      </div>
      <label>Client mobile (the only number that gets check-in texts)</label>
      <p style={{ margin: "0.25rem 0 0" }}>
        <strong>{props.phone || "None on file"}</strong>
      </p>
      <small className="muted">This is also his login number, so it can&rsquo;t be changed here. To change it, set CLIENT_PHONE on Railway, redeploy, then clear it.</small>
      <label>Check-in texts</label>
      <small className="muted">Texts go out at the times you pick, day or night (Pacific time).</small>
      <div style={{ marginTop: "0.5rem" }}>
        <SlotsEditor initial={props.slots} />
      </div>
      <label htmlFor="reminderTime">Reminder the day before the call, at</label>
      <input id="reminderTime" name="reminderTime" type="time" defaultValue={props.reminderTime} />
      <label htmlFor="coachAlert">When he replies, tell the coach by</label>
      <select id="coachAlert" name="coachAlert" defaultValue={props.coachAlert}>
        <option value="email">Email</option>
        <option value="text">Text</option>
        <option value="off">Don&rsquo;t tell me (I&rsquo;ll check the app)</option>
      </select>
      <label className="check" style={{ marginTop: "1rem" }}>
        <input type="checkbox" name="textsPaused" defaultChecked={props.textsPaused} /> Pause all texts (vacation, sick week)
      </label>
      {!props.live && <div className="warn">Texts are in test mode right now: nothing is really sent.</div>}
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && <div className="ok" role="status">{state.ok}</div>}
      <button className="btn" style={{ marginTop: "1rem" }} disabled={pending}>
        Save
      </button>
    </form>
  );
}
