"use client";
import { useState, useTransition } from "react";
import type { TaskReview } from "@/lib/schema";
import { reviewTaskAction } from "@/app/actions";

const OPTS: [TaskReview["outcome"], string][] = [
  ["done", "Done"],
  ["notDone", "Not done"],
  ["carry", "Carry over"],
];

export function ReviewRow(props: { callId: number; taskId: number; title: string; color?: string; hours: number | null; outcome?: TaskReview["outcome"]; checkedOff?: boolean }) {
  const [hours, setHours] = useState(props.hours?.toString() ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pick = (o: TaskReview["outcome"]) =>
    start(async () => {
      const r = await reviewTaskAction(props.callId, props.taskId, o, hours === "" ? null : Number(hours));
      setError(r.error ?? null);
    });
  return (
    <div className="review" style={{ ["--mcolor" as string]: props.color ?? "#cfcac0" }} data-testid={`review-${props.taskId}`}>
      <b>{props.title}</b>
      {props.checkedOff && !props.outcome && <small className="muted"> · he checked it off</small>}
      <div className="row">
        <div className="seg" role="group" aria-label={`Outcome for ${props.title}`}>
          {OPTS.map(([o, label]) => (
            <button key={o} className={`${o}${props.outcome === o ? " on" : ""}`} aria-pressed={props.outcome === o} disabled={pending} onClick={() => pick(o)}>
              {label}
            </button>
          ))}
        </div>
        <label style={{ margin: 0, display: "flex", alignItems: "center", gap: "0.4rem" }}>
          Hours
          <input type="number" min={0} step={0.25} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} style={{ width: 90 }} />
        </label>
      </div>
      {error && <div className="error">{error}</div>}
    </div>
  );
}
