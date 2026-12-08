"use client";
import { useState, useTransition } from "react";
import type { AnswerField } from "@/lib/profile";
import { saveAnswerAction } from "@/app/actions";

export function AnswerBox({ field, initial }: { field: AnswerField; initial: string }) {
  const [v, setV] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <textarea value={v} onChange={(e) => setV(e.target.value)} rows={4} aria-label={field} />
      <div className="row" style={{ marginTop: "0.5rem" }}>
        <button
          className="btn small"
          disabled={pending || v === saved}
          onClick={() =>
            start(async () => {
              const r = await saveAnswerAction(field, v);
              if (r.error) setMsg(r.error);
              else {
                setSaved(v);
                setMsg("Saved.");
              }
            })
          }
        >
          Save
        </button>
        {msg && <small className="muted">{msg}</small>}
      </div>
    </>
  );
}
