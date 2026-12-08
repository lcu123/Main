"use client";
import { useActionState } from "react";
import { callStepAction, type Result } from "@/app/actions";
import { STEP_COUNT_CLIENT } from "./steps";

/** Saves this step's fields, then moves. Interactive lists stay outside the form (no nested forms). */
export function StepForm({ callId, step, finish = false, children }: { callId: number; step: number; finish?: boolean; children: React.ReactNode }) {
  const [state, action, pending] = useActionState<Result, FormData>(callStepAction.bind(null, callId, step), {});
  return (
    <form action={action}>
      {children}
      {state.error && <div className="error" role="alert">{state.error}</div>}
      <div className="wizfoot">
        {/* Next comes first in the page so Enter in a field moves forward; CSS order puts Back on the left. */}
        {finish ? (
          <button className="btn" name="finish" value="1" disabled={pending} style={{ order: 2 }}>
            Finish call
          </button>
        ) : (
          <button className="btn" name="go" value={Math.min(step + 1, STEP_COUNT_CLIENT)} disabled={pending} style={{ order: 2 }}>
            Next
          </button>
        )}
        {step > 1 ? (
          <button className="btn outline" name="go" value={step - 1} disabled={pending} style={{ order: 1 }}>
            Back
          </button>
        ) : (
          <span style={{ order: 1 }} />
        )}
      </div>
    </form>
  );
}

/** Back/Next only, for steps whose work is done in the lists above. */
export function StepNav({ callId, step }: { callId: number; step: number }) {
  return <StepForm callId={callId} step={step}>{null}</StepForm>;
}
