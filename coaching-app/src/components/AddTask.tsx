"use client";
import { useState, useTransition } from "react";
import type { Milestone } from "@/lib/schema";
import { addTaskAction } from "@/app/actions";

export function AddTask({ milestones }: { milestones: Milestone[] }) {
  const [title, setTitle] = useState("");
  const [mid, setMid] = useState<string>(milestones[0] ? String(milestones[0].id) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="row"
      style={{ marginBottom: "0.75rem" }}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addTaskAction(title, mid ? Number(mid) : null);
          if (r.error) setError(r.error);
          else {
            setTitle("");
            setError(null);
          }
        });
      }}
    >
      <input className="grow" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Task Title" aria-label="Task title" style={{ flexBasis: 240 }} />
      <select value={mid} onChange={(e) => setMid(e.target.value)} aria-label="Milestone" style={{ flex: "1 1 160px", width: "auto" }}>
        <option value="">No milestone</option>
        {milestones.map((m) => (
          <option key={m.id} value={m.id}>
            {m.title}
          </option>
        ))}
      </select>
      <button className="btn" disabled={pending || !title.trim()}>
        Add
      </button>
      {error && <div className="error" style={{ width: "100%" }}>{error}</div>}
    </form>
  );
}
