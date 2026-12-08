"use client";
import { useEffect, useState } from "react";

export function CallTimer({ startedAt, target }: { startedAt: string; target: number }) {
  const start = new Date(startedAt).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = now === null ? 0 : Math.max(0, Math.floor((now - start) / 1000));
  const over = s > target * 60;
  return (
    <span className={`timer${over ? " over" : ""}`} aria-label={`${Math.floor(s / 60)} minutes of ${target}`} title={`Aim for ${target} minutes`}>
      {now === null ? "--:--" : `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`} / {target}:00
    </span>
  );
}
