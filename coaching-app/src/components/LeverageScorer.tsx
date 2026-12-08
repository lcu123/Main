"use client";
import { useEffect, useState, useTransition } from "react";
import { Radar } from "./Radar";
import { LEVERAGE } from "@/content/words";
import { saveLeverageAction } from "@/app/actions";

export function LeverageScorer({
  taskId,
  title,
  initial,
  color,
  onClose,
}: {
  taskId: number;
  title: string;
  initial: number[] | null;
  color?: string;
  onClose: () => void;
}) {
  const Q = LEVERAGE.questions;
  const [answers, setAnswers] = useState<number[]>(initial && initial.length === Q.length ? initial : Q.map(() => 0));
  const [i, setI] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const finished = i >= Q.length;
  const sum = answers.reduce((a, b) => a + b, 0);
  const pct = Math.round((sum / (Q.length * 5)) * 100);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (!finished && /^[1-5]$/.test(e.key)) pick(Number(e.key));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function pick(v: number) {
    const next = answers.map((a, k) => (k === i ? v : a));
    setAnswers(next);
    // Move on, or to the first one still missing.
    const missing = next.findIndex((a) => a === 0);
    setTimeout(() => setI(missing === -1 ? Q.length : i + 1 < Q.length && next[i + 1] === 0 ? i + 1 : missing), 160);
  }

  function complete() {
    start(async () => {
      const r = await saveLeverageAction(taskId, answers);
      if (r.error) setError(r.error);
      else onClose();
    });
  }

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-label={LEVERAGE.title} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>{LEVERAGE.title}</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p style={{ fontWeight: 600 }}>{title}</p>
        <div className="progress" aria-label="Questions">
          {Q.map((_, k) => (
            <span key={k} className={k === i ? "on" : answers[k] ? "did" : ""}>
              <button className="linkbtn" style={{ color: "inherit", textDecoration: "none" }} onClick={() => setI(k)} aria-label={`Question ${k + 1}`}>
                {String(k + 1).padStart(2, "0")}
              </button>
            </span>
          ))}
          <span className={finished ? "on" : ""}>
            <button className="linkbtn" style={{ color: "inherit", textDecoration: "none" }} onClick={() => answers.every(Boolean) && setI(Q.length)} aria-label="Result">
              Result
            </button>
          </span>
        </div>
        <div className="scorer">
          <div>
            {!finished ? (
              <>
                <small>
                  {String(i + 1).padStart(2, "0")} / {String(Q.length).padStart(2, "0")}
                </small>
                <h3 style={{ fontSize: "1.25rem" }}>{Q[i].q}</h3>
                {"note" in Q[i] && Q[i].note && <small>{Q[i].note}</small>}
                <div className="answers" role="radiogroup" aria-label={Q[i].q}>
                  {Q[i].a.map((label, k) => (
                    <button key={k} role="radio" aria-checked={answers[i] === k + 1} className={answers[i] === k + 1 ? "on" : ""} onClick={() => pick(k + 1)}>
                      <b>{k + 1}</b> {label}
                    </button>
                  ))}
                </div>
                {i > 0 && (
                  <button className="btn outline small" style={{ marginTop: "0.75rem" }} onClick={() => setI(i - 1)}>
                    Back
                  </button>
                )}
              </>
            ) : (
              <div style={{ textAlign: "center" }}>
                <div className="bigpct" data-testid="leverage-result">
                  {pct}%
                </div>
                <p style={{ fontSize: "1.1rem", fontWeight: 650 }}>{LEVERAGE.resultSuffix}</p>
                <table className="simple" style={{ textAlign: "left", marginBottom: "1rem" }}>
                  <tbody>
                    {Q.map((q, k) => (
                      <tr key={k}>
                        <td>
                          {k + 1}. {q.axis}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <b>{answers[k]}</b> / 5
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {error && <div className="error">{error}</div>}
                <button className="btn block" onClick={complete} disabled={pending}>
                  {LEVERAGE.button}
                </button>
              </div>
            )}
          </div>
          <div className="radarwrap">
            <Radar values={answers} labels={Q.map((q) => q.axis)} color={color} highlight={finished ? undefined : i} />
          </div>
        </div>
      </div>
    </div>
  );
}
