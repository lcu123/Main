"use client";
import { useOptimistic, useState, useTransition } from "react";
import type { Milestone, Role, Task, TaskType } from "@/lib/schema";
import { TASK_TYPES, type TypedTaskType } from "@/content/words";
import {
  addStepAction,
  checkOffAction,
  commitTaskAction,
  removeStepAction,
  setTypeAction,
  toggleStepAction,
  uncommitTaskAction,
} from "@/app/actions";
import { LeverageScorer } from "./LeverageScorer";
import { EditTask } from "./EditTask";

const ORDER: TypedTaskType[] = ["highLeverage", "selfCare", "orgDelegation", "habit", "none"];

export function TaskRow({
  task,
  milestones,
  role,
  showCommit = true,
}: {
  task: Task;
  milestones: Milestone[];
  role: Role;
  showCommit?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [editing, setEditing] = useState(false);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [stepText, setStepText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [steps, flipStep] = useOptimistic(task.steps, (list, id: string) => list.map((s) => (s.id === id ? { ...s, done: !s.done } : s)));
  const toggle = (id: string) =>
    start(async () => {
      flipStep(id);
      const r = await toggleStepAction(task.id, id);
      if (r.error) setError(r.error);
    });

  const m = milestones.find((x) => x.id === task.milestoneId);
  const color = m?.color;
  const typed = task.type !== "unset" ? TASK_TYPES[task.type as TypedTaskType] : null;
  const doneSteps = steps.filter((s) => s.done).length;
  const isDone = task.status === "done";

  const go = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? null);
    });

  function chooseType(t: TaskType) {
    setMenu(false);
    if (t === "highLeverage") {
      setScoring(true);
      return;
    }
    go(() => setTypeAction(task.id, t));
  }

  return (
    <div
      className={`task${isDone ? " done" : ""}`}
      style={{ ["--mcolor" as string]: color ?? "#cfcac0" }}
      data-testid={`task-${task.id}`}
    >
      <div className="task-main">
        <button
          className={`typecircle${typed ? " set" : ""}`}
          onClick={() => setMenu(true)}
          aria-label={typed ? `Task type: ${typed.name}. Change` : "Set task type"}
          title={typed ? typed.name : "Set task type"}
        >
          {typed ? typed.icon : ""}
          {typed && <span className="chk">✓</span>}
        </button>
        <div className="task-title" onDoubleClick={() => setEditing(true)}>
          <div>{task.title}</div>
          <div className="task-meta">
            {m ? m.title : "No milestone"}
            {task.status === "committed" && task.whenPlanned ? ` · ${task.whenPlanned}` : ""}
            {task.plannedHours ? ` · plan ${task.plannedHours}h` : ""}
            {task.hoursSpent ? ` · spent ${task.hoursSpent}h` : ""}
          </div>
        </div>
        <div className="task-actions">
          <button
            className="iconbtn"
            onClick={() => setStepsOpen(!stepsOpen)}
            aria-expanded={stepsOpen}
            aria-label={`Implementation steps (${doneSteps} of ${task.steps.length} done)`}
            title="Implementation steps"
          >
            ☰{task.steps.length ? <small style={{ marginLeft: 3 }}>{doneSteps}/{task.steps.length}</small> : null}
          </button>
          {task.type === "highLeverage" && task.leveragePct !== null && (
            <button className="pct linkbtn" style={{ textDecoration: "none" }} onClick={() => setScoring(true)} title="Score again">
              {task.leveragePct}%
            </button>
          )}
          {(task.status === "committed" || isDone) && (
            <button
              className="iconbtn"
              onClick={() => go(() => checkOffAction(task.id))}
              aria-label={isDone ? "Mark not done" : "Check off as done"}
              title={isDone ? "Mark not done" : "Check off as done"}
              style={isDone ? { background: "var(--green)", color: "#fff", borderColor: "var(--green)" } : undefined}
            >
              ✓
            </button>
          )}
          {showCommit && role === "coach" && task.status === "uncommitted" && (
            <button className="btn small navy" disabled={pending} onClick={() => go(() => commitTaskAction(task.id, task.plannedHours, task.whenPlanned))}>
              Commit
            </button>
          )}
          {showCommit && role === "coach" && task.status === "committed" && (
            <button className="btn small outline" disabled={pending} onClick={() => go(() => uncommitTaskAction(task.id))}>
              Uncommit
            </button>
          )}
          <button className="iconbtn" onClick={() => setEditing(true)} aria-label="Edit task" title="Edit task (or double-click it)">
            ⋯
          </button>
        </div>
      </div>

      {task.coachNote && (
        <div className="coachnote">
          <b>Coach:</b> {task.coachNote}
        </div>
      )}

      {stepsOpen && (
        <div className="steps">
          {task.steps.length === 0 && <small>No implementation steps yet.</small>}
          <ul>
            {steps.map((s) => (
              <li key={s.id} className={s.done ? "done" : ""}>
                <input type="checkbox" checked={s.done} onChange={() => toggle(s.id)} aria-label={s.title} />
                <span style={{ flex: 1 }}>{s.title}</span>
                <button className="iconbtn" style={{ height: 28, minWidth: 28 }} aria-label={`Delete step ${s.title}`} onClick={() => go(() => removeStepAction(task.id, s.id))}>
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              if (!stepText.trim()) return;
              go(async () => {
                const r = await addStepAction(task.id, stepText);
                if (!r.error) setStepText("");
                return r;
              });
            }}
          >
            <input className="grow" value={stepText} onChange={(e) => setStepText(e.target.value)} placeholder="Step title" aria-label="New step title" />
            <button className="btn small" disabled={pending || !stepText.trim()}>
              Add
            </button>
          </form>
        </div>
      )}

      {error && (
        <div className="error" style={{ margin: "0 0.7rem 0.6rem" }}>
          {error}
        </div>
      )}

      {menu && (
        <TypeMenu
          current={task.type}
          onPick={chooseType}
          onReset={() => {
            setMenu(false);
            go(() => setTypeAction(task.id, "unset"));
          }}
          onComplete={() => {
            setMenu(false);
            go(() => checkOffAction(task.id));
          }}
          isDone={isDone}
          onClose={() => setMenu(false)}
        />
      )}
      {scoring && (
        <LeverageScorer taskId={task.id} title={task.title} initial={task.leverageAnswers} color={color} onClose={() => setScoring(false)} />
      )}
      {editing && <EditTask task={task} milestones={milestones} role={role} onClose={() => setEditing(false)} />}
    </div>
  );
}

function TypeMenu({
  current,
  onPick,
  onReset,
  onComplete,
  onClose,
  isDone,
}: {
  current: TaskType;
  onPick: (t: TaskType) => void;
  onReset: () => void;
  onComplete: () => void;
  onClose: () => void;
  isDone: boolean;
}) {
  const R = 95;
  return (
    <div className="radial-back" role="dialog" aria-modal="true" aria-label="Task type" onClick={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="radial-box">
        <div className="modal-head">
          <h2>Task type</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Close" autoFocus>
            ✕
          </button>
        </div>
        <div className="radial">
          <div className="hub">Pick one</div>
          {ORDER.map((t, i) => {
            const a = -Math.PI / 2 + (i * 2 * Math.PI) / ORDER.length;
            const T = TASK_TYPES[t];
            return (
              <button
                key={t}
                className={`spoke${current === t ? " on" : ""}`}
                style={{ transform: `translate(${Math.cos(a) * R}px, ${Math.sin(a) * R}px)` }}
                onClick={() => onPick(t)}
                aria-label={T.name}
                title={T.text}
              >
                <span aria-hidden>{T.icon}</span>
                <small>{T.name}</small>
              </button>
            );
          })}
        </div>
        <div className="legend">
          {ORDER.map((t) => (
            <div key={t}>
              <span aria-hidden>{TASK_TYPES[t].icon}</span>
              <span>
                <b>{TASK_TYPES[t].name}:</b> {TASK_TYPES[t].text}
              </span>
            </div>
          ))}
        </div>
        <div className="row" style={{ marginTop: "1rem", justifyContent: "space-between" }}>
          <button className="btn outline small" onClick={onReset}>
            Reset: Remove task type
          </button>
          <button className="btn green small" onClick={onComplete}>
            {isDone ? "Mark not done" : "Mark as completed!"}
          </button>
        </div>
      </div>
    </div>
  );
}
