"use client";

import { useState } from "react";

const HOUR = 3600;

/** Pick a MaxSessionDuration and a DurationSeconds and see what STS does with them. */
export function SessionTimeline() {
  const [max, setMax] = useState(1);
  const [ask, setAsk] = useState(1);
  const [chained, setChained] = useState(false);

  const askSeconds = ask * HOUR;
  const maxSeconds = max * HOUR;
  let verdict: { ok: boolean; title: string; note: string };
  if (chained && askSeconds > HOUR) {
    verdict = { ok: false, title: "ValidationError", note: "Role chaining (assuming a role from a role session) caps every session at 1 hour, whatever MaxSessionDuration says." };
  } else if (askSeconds > maxSeconds) {
    verdict = { ok: false, title: "ValidationError", note: `The requested DurationSeconds (${askSeconds}) exceeds the MaxSessionDuration set for this role (${maxSeconds}).` };
  } else {
    verdict = { ok: true, title: `Credentials valid for ${ask} hour${ask === 1 ? "" : "s"}`, note: "Expiration comes back with the credentials. Refresh by assuming the role again before then — the SDK's credential providers do this for you." };
  }
  const pct = (h: number) => `${(h / 12) * 100}%`;

  return (
    <div aria-label="Session duration explorer" className="rounded-[22px] border border-[var(--sc-line)] bg-gradient-to-b from-white to-[#f6f3ec] p-5 shadow-[var(--sc-shadow-sm)] sm:p-6">
      <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[var(--sc-accent)]">Try it · How long does a session live?</p>
      <p className="mt-1 text-[14px] text-[var(--sc-ink-3)]">
        A role&apos;s <code className="sc-inline">MaxSessionDuration</code> (1–12 hours, default 1) caps what <code className="sc-inline">DurationSeconds</code> may ask for (15 minutes to that maximum).
      </p>

      <div className="relative mt-6 h-9 overflow-hidden rounded-xl bg-[#efece4]" aria-hidden>
        <div className="absolute inset-y-0 left-0 bg-[var(--sc-alola)] opacity-35" style={{ width: pct(max) }} />
        <div className={`absolute inset-y-0 left-0 ${verdict.ok ? "bg-[var(--sc-alola)]" : "bg-rose-500"}`} style={{ width: pct(ask), opacity: 0.85 }} />
        {chained && <div className="absolute inset-y-0 w-[3px] bg-[var(--sc-ink)]" style={{ left: pct(1) }} />}
      </div>
      <div className="relative mt-1 h-4 font-mono text-[11px] text-[var(--sc-ink-3)]" aria-hidden>
        {[1, 4, 8, 12].map((h) => (
          <span key={h} className="absolute -translate-x-1/2" style={{ left: pct(h) }}>
            {h}h
          </span>
        ))}
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="block text-[12px] font-semibold uppercase tracking-wider text-[var(--sc-ink-3)]">
          MaxSessionDuration <span className="tabular-nums text-[var(--sc-ink)]">{max}h</span>
          <input type="range" min={1} max={12} value={max} onChange={(e) => setMax(Number(e.target.value))} className="mt-2 block w-full accent-[var(--sc-accent)]" />
        </label>
        <label className="block text-[12px] font-semibold uppercase tracking-wider text-[var(--sc-ink-3)]">
          DurationSeconds <span className="tabular-nums text-[var(--sc-ink)]">{askSeconds}</span>
          <input type="range" min={1} max={12} value={ask} onChange={(e) => setAsk(Number(e.target.value))} className="mt-2 block w-full accent-[var(--sc-accent)]" />
        </label>
      </div>
      <label className="mt-3 flex items-center gap-2 text-[13.5px] font-medium text-[var(--sc-ink-2)]">
        <input type="checkbox" checked={chained} onChange={(e) => setChained(e.target.checked)} className="h-4 w-4 accent-[var(--sc-accent)]" />
        The caller is itself a role session (role chaining)
      </label>

      <div className="mt-4 rounded-2xl border border-[var(--sc-line)] bg-white p-4" aria-live="polite">
        <p className={`font-mono text-[15px] font-semibold ${verdict.ok ? "text-emerald-700" : "text-rose-700"}`}>{verdict.title}</p>
        <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--sc-ink-2)]">{verdict.note}</p>
      </div>
      <p className="mt-4 text-[12.5px] text-[var(--sc-ink-3)]">Sessions AWS services create for themselves (a Lambda function assuming its execution role) aren&apos;t limited by MaxSessionDuration.</p>
    </div>
  );
}
