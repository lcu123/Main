"use client";
import { useState, useTransition } from "react";
import type { Milestone } from "@/lib/schema";
import { addMilestoneAction, deleteMilestoneAction, updateMilestoneAction } from "../actions";
import { ONBOARDING } from "@/content/words";

export function ProjectList({ milestones }: { milestones: Milestone[] }) {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const add = () =>
    start(async () => {
      const r = await addMilestoneAction(text);
      if (r.error) setError(r.error);
      else {
        setText("");
        setError(null);
      }
    });

  return (
    <div className="stack" style={{ marginTop: "1rem" }}>
      <ul className="mlist">
        {milestones.map((m, i) => (
          <li key={m.id} style={{ ["--mcolor" as string]: m.color }}>
            <span className="dot" />
            {editing === m.id ? (
              <>
                <input
                  className="grow"
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  aria-label="Project"
                  autoFocus
                />
                <button
                  className="btn small"
                  disabled={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await updateMilestoneAction(m.id, editText, m.color);
                      if (r.error) setError(r.error);
                      else setEditing(null);
                    })
                  }
                >
                  Save
                </button>
              </>
            ) : (
              <>
                <span style={{ flex: 1 }}>
                  <b>Project {i + 1}:</b> {m.title}
                </span>
                <button
                  className="iconbtn"
                  aria-label={`Edit ${m.title}`}
                  onClick={() => {
                    setEditing(m.id);
                    setEditText(m.title);
                  }}
                >
                  ✎
                </button>
                <button
                  className="iconbtn"
                  aria-label={`Delete ${m.title}`}
                  disabled={pending}
                  onClick={() => start(async () => void (await deleteMilestoneAction(m.id)))}
                >
                  🗑
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {milestones.length < 8 ? (
        <div className="row">
          <input
            className="grow"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (text.trim()) add();
              }
            }}
            placeholder={milestones.length ? ONBOARDING.bigGoal.addAnother : "Your first big project"}
            aria-label="New project"
          />
          <button className="btn" disabled={pending || !text.trim()} onClick={add}>
            {ONBOARDING.bigGoal.addButton}
          </button>
        </div>
      ) : null}
      {milestones.length > 5 && <div className="warn">More than 5. If everything is a priority, nothing is.</div>}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
