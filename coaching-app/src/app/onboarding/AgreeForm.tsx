"use client";
import { useActionState } from "react";
import { finishOnboardingAction, type Result } from "../actions";
import { ONBOARDING } from "@/content/words";

export function AgreeForm() {
  const [state, action, pending] = useActionState<Result, FormData>(finishOnboardingAction, {});
  return (
    <form action={action}>
      <label className="check">
        <input type="checkbox" name="agree" required /> {ONBOARDING.agreements.checkbox}
      </label>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      <button className="btn block" disabled={pending}>
        {ONBOARDING.agreements.button}
      </button>
    </form>
  );
}
