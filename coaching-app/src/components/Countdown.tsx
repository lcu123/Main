"use client";
import { useEffect, useState } from "react";

export function Countdown({ to }: { to: string }) {
  const target = new Date(to).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, now === null ? 0 : target - now);
  const s = Math.floor(left / 1000);
  const parts: [string, number][] = [
    ["days", Math.floor(s / 86400)],
    ["hours", Math.floor((s % 86400) / 3600)],
    ["mins", Math.floor((s % 3600) / 60)],
    ["secs", s % 60],
  ];
  return (
    <div className="countdown" aria-live="off" aria-label="Time until the next call">
      {parts.map(([label, v]) => (
        <div key={label}>
          <b>{now === null ? "--" : String(v).padStart(2, "0")}</b>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}
