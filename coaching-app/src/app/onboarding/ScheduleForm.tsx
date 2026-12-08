"use client";
import { useActionState } from "react";
import type { CheckInSlot } from "@/lib/schema";
import { onboardingScheduleAction, type Result } from "../actions";
import { ONBOARDING } from "@/content/words";
import { DAY_NAMES } from "@/lib/time";
import { SlotsEditor } from "@/components/SlotsEditor";

export function ScheduleForm(props: { callDay: number; callTime: string; phone: string; slots: CheckInSlot[] }) {
  const [state, action, pending] = useActionState<Result, FormData>(onboardingScheduleAction, {});
  const S = ONBOARDING.schedule;
  return (
    <form action={action}>
      <h1>{S.title}</h1>
      <p>{S.prompt}</p>
      <label>{S.callLabel}</label>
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
      <label>{S.phoneLabel}</label>
      <p style={{ margin: "0.25rem 0 0" }}>
        <strong>{props.phone || "None on file"}</strong>
      </p>
      <small>{S.phoneHelp}</small>
      <label>{S.checkInsLabel}</label>
      <small>{S.checkInsHelp}</small>
      <div style={{ marginTop: "0.5rem" }}>
        <SlotsEditor initial={props.slots} />
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      <div className="wizfoot">
        <a className="btn outline" href="/onboarding?step=7">
          Back
        </a>
        <button className="btn" name="go" value={9} disabled={pending}>
          Next
        </button>
      </div>
    </form>
  );
}
