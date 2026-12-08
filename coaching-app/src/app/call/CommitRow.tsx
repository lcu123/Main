"use client";
import { useState, useTransition } from "react";
import { commitTaskAction, commitWeekAction } from "@/app/actions";

export function CommitRow(props: { id: number; title: string; color?: string; plannedHours: number | null; whenPlanned: string }) {
  const [hours, setHours] = useState(props.plannedHours?.toString() ?? "");
  const [when, setWhen] = useState(props.whenPlanned);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dirty = hours !== (props.plannedHours?.toString() ?? "") || when !== props.whenPlanned;
  return (
    <div className="review" style={{ ["--mcolor" as string]: props.color ?? "#cfcac0" }}>
      <b>{props.title}</b>
      <div className="row">
        <input className="grow" value={when} onChange={(e) => setWhen(e.target.value)} placeholder="When exactly? (e.g. Tue 7-9am)" aria-label={`When for ${props.title}`} />
        <input type="number" min={0} step={0.25} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="Hours" aria-label={`Planned hours for ${props.title}`} style={{ width: 100 }} />
        <button
          className="btn small"
          disabled={pending || !dirty}
          onClick={() =>
            start(async () => {
              const r = await commitTaskAction(props.id, hours === "" ? null : Number(hours), when);
              setMsg(r.error ?? "Saved.");
            })
          }
        >
          Save
        </button>
      </div>
      {msg && <small className="muted">{msg}</small>}
    </div>
  );
}

export function CommitButton({ callId, committedAt, disabled, label }: { callId: number; committedAt: string | null; disabled: boolean; label: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div style={{ margin: "1rem 0" }}>
      <button
        className="btn green block"
        style={{ fontSize: "1.3rem", minHeight: 64 }}
        disabled={disabled || pending}
        onClick={() =>
          start(async () => {
            const r = await commitWeekAction(callId);
            setError(r.error ?? null);
          })
        }
      >
        {label}
      </button>
      {committedAt && (
        <div className="ok" role="status">
          Committed at {new Date(committedAt).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" })}. Changed something? Press it again.
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
