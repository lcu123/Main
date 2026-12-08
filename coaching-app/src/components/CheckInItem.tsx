"use client";
import { useState, useTransition } from "react";
import type { Role } from "@/lib/schema";
import { markSeenAction } from "@/app/actions";

export type CheckInView = {
  id: number;
  kind: string;
  state: string;
  sentAt: string | null;
  messageText: string;
  error: string | null;
  replyText: string | null;
  repliedAt: string | null;
  parsedStatus: string | null;
  seenByCoach: boolean;
  coachNote: string;
  taskTitle: string | null;
};

const KIND: Record<string, string> = { checkin: "Check-in", followup: "Follow-up", reminder: "Call reminder", inbound: "He texted" };
const STATE: Record<string, string> = { sent: "sent", dry_run: "test mode, not sent", failed: "failed", sending: "sending…", received: "received" };
const STATUS: Record<string, string> = { notStarted: "1 · Not started", inProgress: "2 · Working on it", done: "3 · Done", other: "Note" };

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

export function CheckInItem({ item, role }: { item: CheckInView; role: Role }) {
  const [note, setNote] = useState(item.coachNote);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const unseen = role === "coach" && item.replyText && !item.seenByCoach;
  return (
    <div className={`msg${unseen ? " unseen" : ""}`} data-testid={`checkin-${item.id}`}>
      <div className="meta">
        <b>{KIND[item.kind] ?? item.kind}</b>
        {item.taskTitle ? ` · ${item.taskTitle}` : ""}
        {item.sentAt ? ` · ${when(item.sentAt)} · ${STATE[item.state] ?? item.state}` : ""}
      </div>
      {item.messageText && <div className="bubble out">{item.messageText}</div>}
      {item.error && <div className="error">{item.error}</div>}
      {item.replyText && (
        <>
          <div className="meta" style={{ marginTop: "0.5rem" }}>
            Reply · {when(item.repliedAt)}
            {item.parsedStatus ? ` · ${STATUS[item.parsedStatus] ?? item.parsedStatus}` : ""}
          </div>
          <div className="bubble in">{item.replyText}</div>
        </>
      )}
      {role === "coach" && item.replyText && (
        <form
          className="row"
          style={{ marginTop: "0.6rem" }}
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await markSeenAction(item.id, note);
              setError(r.error ?? null);
            });
          }}
        >
          <input className="grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Your note (only you see it)" aria-label="Coach note" />
          <button className="btn small" disabled={pending}>
            {item.seenByCoach ? "Save note" : "Mark seen"}
          </button>
        </form>
      )}
      {role === "client" && item.replyText && item.seenByCoach && (
        <div className="meta" style={{ marginTop: "0.4rem" }}>
          Coach saw it.
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
