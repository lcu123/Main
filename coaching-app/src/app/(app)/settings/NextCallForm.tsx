"use client";
import { useActionState } from "react";
import { setNextCallAction, type Result } from "@/app/actions";

export function NextCallForm({ date, time }: { date: string; time: string }) {
  const [state, action, pending] = useActionState<Result, FormData>(setNextCallAction, {});
  return (
    <form action={action}>
      <div className="row">
        <input type="date" name="nextDate" defaultValue={date} aria-label="Next call date" required style={{ flex: "1 1 160px" }} />
        <input type="time" name="nextTime" defaultValue={time} aria-label="Next call time" required style={{ flex: "1 1 140px" }} />
        <button className="btn" disabled={pending}>
          Move it
        </button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && <div className="ok" role="status">{state.ok}</div>}
    </form>
  );
}
