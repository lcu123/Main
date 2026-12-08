"use client";
import { useState } from "react";
import type { CheckInSlot } from "@/lib/schema";
import { DAY_NAMES } from "@/lib/time";

/** Rows of day + time, posted as ciDay / ciTime. */
export function SlotsEditor({ initial }: { initial: CheckInSlot[] }) {
  const [slots, setSlots] = useState<CheckInSlot[]>(initial.length ? initial : [{ day: 3, time: "12:00" }]);
  return (
    <div className="stack">
      {slots.map((s, i) => (
        <div className="row" key={i} style={{ flexWrap: "nowrap" }}>
          <select
            name="ciDay"
            value={s.day}
            aria-label={`Text ${i + 1} day`}
            onChange={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, day: Number(e.target.value) } : x)))}
            style={{ flex: "1 1 0", minWidth: 0 }}
          >
            {DAY_NAMES.slice(1).map((d, k) => (
              <option key={d} value={k + 1}>
                {d.slice(0, 3)}
              </option>
            ))}
          </select>
          <input
            type="time"
            name="ciTime"
            value={s.time}
            min="08:00"
            max="19:59"
            aria-label={`Text ${i + 1} time`}
            onChange={(e) => setSlots(slots.map((x, j) => (j === i ? { ...x, time: e.target.value } : x)))}
            style={{ flex: "1.2 1 0", minWidth: 0 }}
          />
          <button type="button" className="iconbtn" aria-label="Remove this text" onClick={() => setSlots(slots.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      {slots.length < 7 && (
        <button type="button" className="btn outline small" onClick={() => setSlots([...slots, { day: 5, time: "12:00" }])}>
          + Add a check-in text
        </button>
      )}
    </div>
  );
}
