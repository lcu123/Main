"use client";
import { discardCallAction } from "@/app/actions";

export function DiscardButton({ callId }: { callId: number }) {
  return (
    <button
      className="linkbtn"
      onClick={() => {
        if (confirm("Throw away this call? Task changes already made stay as they are.")) void discardCallAction(callId);
      }}
    >
      Started this by mistake? Throw it away
    </button>
  );
}
