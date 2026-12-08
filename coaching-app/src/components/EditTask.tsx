"use client";
import { useOptimistic, useState, useTransition } from "react";
import type { Milestone, Role, Task } from "@/lib/schema";
import { DASHBOARD } from "@/content/words";
import { addStepAction, archiveTaskAction, checkOffAction, deleteTaskAction, removeStepAction, toggleStepAction, updateTaskAction } from "@/app/actions";

export function EditTask({ task, milestones, role, onClose }: { task: Task; milestones: Milestone[]; role: Role; onClose: () => void }) {
  const [title, setTitle] = useState(task.title);
  const [milestoneId, setMilestoneId] = useState<string>(task.milestoneId ? String(task.milestoneId) : "");
  const [hours, setHours] = useState(task.hoursSpent?.toString() ?? "");
  const [note, setNote] = useState(task.coachNote);
  const [stepText, setStepText] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [steps, flipStep] = useOptimistic(task.steps, (list, id: string) => list.map((s) => (s.id === id ? { ...s, done: !s.done } : s)));
  const toggle = (id: string) =>
    start(async () => {
      flipStep(id);
      const r = await toggleStepAction(task.id, id);
      if (r.error) setError(r.error);
    });

  const go = (fn: () => Promise<{ error?: string }>, close = false) =>
    start(async () => {
      const r = await fn();
      if (r.error) setError(r.error);
      else {
        setError(null);
        if (close) onClose();
      }
    });

  const save = (then?: () => Promise<{ error?: string }>) =>
    go(async () => {
      const r = await updateTaskAction(task.id, {
        title,
        milestoneId: milestoneId ? Number(milestoneId) : null,
        hoursSpent: hours === "" ? null : Number(hours),
        ...(role === "coach" ? { coachNote: note } : {}),
      });
      if (r.error || !then) return r;
      return then();
    }, true);

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label="Edit task" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal small">
        <div className="modal-head">
          <h2>Edit Task</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <label htmlFor="et-m">Task milestone</label>
        <select id="et-m" value={milestoneId} onChange={(e) => setMilestoneId(e.target.value)}>
          <option value="">No milestone</option>
          {milestones.map((m) => (
            <option key={m.id} value={m.id}>
              ● {m.title}
              {m.isActive ? "" : " (dropped)"}
            </option>
          ))}
        </select>
        <label htmlFor="et-t">Task title</label>
        <input id="et-t" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="et-h">Hours spent</label>
        <input id="et-h" type="number" min={0} step={0.25} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />

        <label>Implementation Steps</label>
        {task.steps.length === 0 ? (
          <div className="empty yellow">No Implementation Steps</div>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {steps.map((s) => (
              <li key={s.id} className="row" style={{ padding: "0.2rem 0" }}>
                <input type="checkbox" checked={s.done} onChange={() => toggle(s.id)} aria-label={s.title} />
                <span style={{ flex: 1, textDecoration: s.done ? "line-through" : undefined }}>{s.title}</span>
                <button className="iconbtn" aria-label={`Delete step ${s.title}`} onClick={() => go(() => removeStepAction(task.id, s.id))}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="row" style={{ marginTop: "0.5rem" }}>
          <input className="grow" value={stepText} onChange={(e) => setStepText(e.target.value)} placeholder="Title" aria-label="New step title" />
          <button
            className="btn small"
            disabled={!stepText.trim() || pending}
            onClick={() =>
              go(async () => {
                const r = await addStepAction(task.id, stepText);
                if (!r.error) setStepText("");
                return r;
              })
            }
          >
            Add
          </button>
        </div>

        {role === "coach" ? (
          <>
            <label htmlFor="et-n">Coach note</label>
            <textarea id="et-n" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
          </>
        ) : task.coachNote ? (
          <div className="coachnote" style={{ margin: "0.75rem 0 0" }}>
            <b>Coach:</b> {task.coachNote}
          </div>
        ) : null}

        {error && <div className="error">{error}</div>}

        <div className="stack" style={{ marginTop: "1rem" }}>
          <button className="btn outline block" disabled={pending} onClick={() => save()}>
            Update Task
          </button>
          {task.status !== "archived" && (
            <button className="btn green block" disabled={pending} onClick={() => save(() => archiveTaskAction(task.id))}>
              Completed! Send to archive
            </button>
          )}
          {task.status !== "archived" && (
            <button className="btn yellow block" disabled={pending} onClick={() => save(() => checkOffAction(task.id))}>
              {task.status === "done" ? "Mark not done" : "Check off as done"}
            </button>
          )}
          {!confirm ? (
            <button className="btn red block" disabled={pending} onClick={() => setConfirm(true)}>
              Delete
            </button>
          ) : (
            <div className="error">
              <p>{DASHBOARD.deleteConfirm}</p>
              <div className="row">
                <button className="btn red small" onClick={() => go(() => deleteTaskAction(task.id), true)}>
                  Yes, delete it
                </button>
                <button className="btn outline small" onClick={() => setConfirm(false)}>
                  Keep it
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
