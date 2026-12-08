"use client";
import { useActionState } from "react";
import { saveCoachNotesAction, type Result } from "@/app/actions";

export function CoachNotes({ initial }: { initial: string }) {
  const [state, action, pending] = useActionState<Result, FormData>(saveCoachNotesAction, {});
  return (
    <form action={action}>
      <textarea name="notes" defaultValue={initial} rows={5} aria-label="Coach notes" />
      <div className="row" style={{ marginTop: "0.5rem" }}>
        <button className="btn small" disabled={pending}>
          Save notes
        </button>
        {state.ok && <small className="muted">{state.ok}</small>}
        {state.error && <span className="error">{state.error}</span>}
      </div>
    </form>
  );
}
