"use client";

import { useMemo, useState } from "react";
import { FiCheck, FiMinus, FiX } from "react-icons/fi";
import { ACCOUNT, BUCKET_ARN, TABLE_ARN, evaluate, toPolicy, type Doc, type Policy } from "@/lib/iam/policy";

const ROLE = `arn:aws:iam::${ACCOUNT}:role/PokedexApiRole`;

type Layer = { id: string; label: string; detail: string; policy: Policy; on: boolean };

const doc = (statements: Doc[]): Doc => ({ Version: "2012-10-17", Statement: statements });

const LAYERS: Layer[] = [
  {
    id: "identity",
    label: "Identity policy",
    detail: "Allow dynamodb:* on the alola-pokedex table.",
    policy: toPolicy(doc([{ Sid: "TableAccess", Effect: "Allow", Action: "dynamodb:*", Resource: [TABLE_ARN, `${TABLE_ARN}/index/*`] }]), "identity", "Identity policy"),
    on: true,
  },
  {
    id: "deny",
    label: "Explicit deny",
    detail: "Deny dynamodb:DeleteItem and dynamodb:DeleteTable, in the same identity policy.",
    policy: toPolicy(doc([{ Sid: "NeverDelete", Effect: "Deny", Action: ["dynamodb:DeleteItem", "dynamodb:DeleteTable"], Resource: "*" }]), "identity", "Identity policy (Deny)"),
    on: false,
  },
  {
    id: "resource",
    label: "Bucket policy",
    detail: "The media bucket's own policy allows PokedexApiRole to s3:GetObject.",
    policy: toPolicy(doc([{ Sid: "RoleReads", Effect: "Allow", Principal: { AWS: ROLE }, Action: "s3:GetObject", Resource: `${BUCKET_ARN}/*` }]), "resource", "Bucket policy"),
    on: false,
  },
  {
    id: "boundary",
    label: "Permissions boundary",
    detail: "Caps the role at dynamodb:GetItem, Query and PutItem — on anything.",
    policy: toPolicy(doc([{ Sid: "Cap", Effect: "Allow", Action: ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem"], Resource: "*" }]), "boundary", "Permissions boundary"),
    on: false,
  },
  {
    id: "scp",
    label: "SCP",
    detail: "The organisation allows DynamoDB, S3 and CloudWatch Logs in this account, nothing else.",
    policy: toPolicy(doc([{ Sid: "AllowedServices", Effect: "Allow", Action: ["dynamodb:*", "s3:*", "logs:*"], Resource: "*" }]), "scp", "SCP"),
    on: false,
  },
  {
    id: "session",
    label: "Session policy",
    detail: "Passed to AssumeRole: reads only (GetItem, Query).",
    policy: toPolicy(doc([{ Sid: "ReadOnlySession", Effect: "Allow", Action: ["dynamodb:GetItem", "dynamodb:Query"], Resource: "*" }]), "session", "Session policy"),
    on: false,
  },
];

const REQUESTS = [
  { label: "dynamodb:GetItem on the table", action: "dynamodb:GetItem", resource: TABLE_ARN },
  { label: "dynamodb:PutItem on the table", action: "dynamodb:PutItem", resource: TABLE_ARN },
  { label: "dynamodb:DeleteItem on the table", action: "dynamodb:DeleteItem", resource: TABLE_ARN },
  { label: "dynamodb:DeleteTable", action: "dynamodb:DeleteTable", resource: TABLE_ARN },
  { label: "s3:GetObject on a sprite", action: "s3:GetObject", resource: `${BUCKET_ARN}/sprites/0722-rowlet.png` },
  { label: "iam:CreateUser", action: "iam:CreateUser", resource: `arn:aws:iam::${ACCOUNT}:user/intern` },
];

const OUTCOME = {
  allow: { Icon: FiCheck, cls: "bg-emerald-100 text-emerald-800" },
  deny: { Icon: FiX, cls: "bg-rose-100 text-rose-700" },
  skip: { Icon: FiMinus, cls: "bg-[#efece4] text-[var(--sc-ink-3)]" },
};

/** Toggle the policy layers that apply to PokedexApiRole and watch the enforcement code decide. */
export function DecisionExplorer() {
  const [on, setOn] = useState<Record<string, boolean>>(Object.fromEntries(LAYERS.map((l) => [l.id, l.on])));
  const [req, setReq] = useState(2);

  const result = useMemo(() => {
    const policies = LAYERS.filter((l) => on[l.id]).map((l) => l.policy);
    const r = REQUESTS[req];
    return evaluate({ action: r.action, resource: r.resource, principal: ROLE }, policies);
  }, [on, req]);

  const final = result.decision === "allow" ? { text: "Allowed", cls: "bg-emerald-600 text-white" } : result.decision === "explicitDeny" ? { text: "Denied — explicit deny", cls: "bg-rose-600 text-white" } : { text: "Denied — implicit", cls: "bg-[var(--sc-ink)] text-white" };

  return (
    <div aria-label="Decision explorer" className="rounded-[22px] border border-[var(--sc-line)] bg-gradient-to-b from-white to-[#f6f3ec] p-5 shadow-[var(--sc-shadow-sm)] sm:p-6">
      <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[var(--sc-accent)]">Try it · Decision explorer</p>
      <p className="mt-1 text-[14px] text-[var(--sc-ink-3)]">
        <code className="sc-inline">PokedexApiRole</code> makes a request. Switch policy layers on and off and follow the enforcement code to its decision.
      </p>

      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {LAYERS.map((l) => {
          const checked = on[l.id];
          return (
            <label key={l.id} className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition ${checked ? "border-[var(--sc-ink)] bg-white" : "border-[var(--sc-line)] bg-white/60"}`}>
              <input type="checkbox" checked={checked} onChange={(e) => setOn({ ...on, [l.id]: e.target.checked })} className="mt-1 h-4 w-4 accent-[var(--sc-accent)]" />
              <span>
                <span className="block text-[13.5px] font-semibold text-[var(--sc-ink)]">{l.label}</span>
                <span className="block text-[12.5px] leading-snug text-[var(--sc-ink-3)]">{l.detail}</span>
              </span>
            </label>
          );
        })}
      </div>

      <label className="mt-4 grid gap-1 text-[12px] font-semibold uppercase tracking-wider text-[var(--sc-ink-3)]">
        Request
        <select value={req} onChange={(e) => setReq(Number(e.target.value))} className="h-10 rounded-xl border border-[var(--sc-line)] bg-white px-3 font-mono text-[13.5px] normal-case tracking-normal text-[var(--sc-ink)] focus:border-[var(--sc-accent)] focus:outline-none">
          {REQUESTS.map((r, i) => (
            <option key={r.label} value={i}>
              {r.label}
            </option>
          ))}
        </select>
      </label>

      <ol className="mt-4 grid gap-2" aria-live="polite">
        {result.steps.map((s, i) => {
          const o = OUTCOME[s.outcome];
          return (
            <li key={i} className="flex items-start gap-3 rounded-2xl border border-[var(--sc-line)] bg-white p-3">
              <span className={`mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full ${o.cls}`}>
                <o.Icon aria-hidden className="h-3.5 w-3.5" />
                <span className="sr-only">{s.outcome}</span>
              </span>
              <span>
                <span className="block text-[13.5px] font-semibold text-[var(--sc-ink)]">
                  {s.stage}
                  {s.sid && <span className="ml-2 rounded bg-[#efece4] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--sc-ink-2)]">{s.sid}</span>}
                </span>
                <span className="block text-[13px] leading-snug text-[var(--sc-ink-2)]">{s.note}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className={`mt-4 inline-flex items-center rounded-full px-3 py-1.5 text-[13px] font-bold ${final.cls}`}>{final.text}</p>
      <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--sc-ink-3)]">
        Order matters: one explicit deny ends the evaluation; the SCP, identity policy, boundary and session policy must all allow; a bucket policy that names the role can allow S3 on its own.
      </p>
    </div>
  );
}
