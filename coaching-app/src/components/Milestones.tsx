"use client";
import { useState, useTransition } from "react";
import type { Milestone } from "@/lib/schema";
import { MILESTONE_COLORS } from "@/content/words";
import { addMilestoneAction, setMilestoneActiveAction, updateMilestoneAction } from "@/app/actions";

export function Milestones({ milestones, dropped = [], canAdd = true }: { milestones: Milestone[]; dropped?: Milestone[]; canAdd?: boolean }) {
  const [editing, setEditing] = useState<Milestone | null>(null);
  const [title, setTitle] = useState("");
  const [color, setColor] = useState("");
  const [adding, setAdding] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const go = (fn: () => Promise<{ error?: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.error) setError(r.error);
      else {
        setError(null);
        after?.();
      }
    });

  return (
    <>
      <ul className="mlist">
        {milestones.map((m) => (
          <li key={m.id} style={{ ["--mcolor" as string]: m.color }}>
            <span className="dot" />
            <span style={{ flex: 1 }}>{m.title}</span>
            <button
              className="iconbtn"
              aria-label={`Edit milestone ${m.title}`}
              onClick={() => {
                setEditing(m);
                setTitle(m.title);
                setColor(m.color);
              }}
            >
              ✎
            </button>
          </li>
        ))}
      </ul>
      {canAdd && (
        <form
          className="row"
          style={{ marginTop: "0.6rem" }}
          onSubmit={(e) => {
            e.preventDefault();
            go(() => addMilestoneAction(adding), () => setAdding(""));
          }}
        >
          <input className="grow" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="New milestone" aria-label="New milestone" />
          <button className="btn small" disabled={pending || !adding.trim()}>
            Add
          </button>
        </form>
      )}
      {milestones.length > 5 && <div className="warn">More than 5 milestones. If everything is a priority, nothing is.</div>}
      {dropped.length > 0 && (
        <details style={{ marginTop: "0.6rem" }}>
          <summary className="muted">Dropped ({dropped.length})</summary>
          <ul className="mlist" style={{ marginTop: "0.4rem" }}>
            {dropped.map((m) => (
              <li key={m.id} style={{ ["--mcolor" as string]: m.color, opacity: 0.7 }}>
                <span className="dot" />
                <span style={{ flex: 1 }}>{m.title}</span>
                <button className="btn small outline" onClick={() => go(() => setMilestoneActiveAction(m.id, true))}>
                  Bring back
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <div className="error">{error}</div>}

      {editing && (
        <div className="modal-back" role="dialog" aria-modal="true" aria-label="Update Milestone" onClick={(e) => e.target === e.currentTarget && setEditing(null)}>
          <div className="modal small">
            <div className="modal-head">
              <h2>Update Milestone</h2>
              <button className="iconbtn" onClick={() => setEditing(null)} aria-label="Close">
                ✕
              </button>
            </div>
            <label htmlFor="ms-name">Name</label>
            <input id="ms-name" value={title} onChange={(e) => setTitle(e.target.value)} />
            <label>Color</label>
            <div className="swatches" role="radiogroup" aria-label="Color">
              {MILESTONE_COLORS.map((c) => (
                <button
                  key={c.hex}
                  role="radio"
                  aria-checked={color === c.hex}
                  aria-label={c.name}
                  title={c.name}
                  className={color === c.hex ? "on" : ""}
                  style={{ background: c.hex }}
                  onClick={() => setColor(c.hex)}
                />
              ))}
            </div>
            {error && <div className="error">{error}</div>}
            <div className="row" style={{ marginTop: "1rem", justifyContent: "space-between" }}>
              <button className="btn outline small" onClick={() => go(() => setMilestoneActiveAction(editing.id, false), () => setEditing(null))}>
                Drop this milestone
              </button>
              <div className="row">
                <button className="btn outline" onClick={() => setEditing(null)}>
                  Close
                </button>
                <button className="btn" disabled={pending} onClick={() => go(() => updateMilestoneAction(editing.id, title, color), () => setEditing(null))}>
                  Update
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
