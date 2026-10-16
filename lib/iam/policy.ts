/**
 * A small model of the IAM policy language: validation of policy documents and the
 * evaluation logic AWS applies to a request (explicit deny → SCP → resource policy →
 * identity policy → permissions boundary → session policy). It supports what the course
 * uses: Action/NotAction, Resource/NotResource, Principal, wildcards, policy variables and
 * the common condition operators with ForAllValues/ForAnyValue and IfExists.
 *
 * Keep this file free of path aliases and JSX: scripts/check-iam-unit.mjs imports it directly,
 * and components/iam/decision-explorer.tsx runs it in the browser.
 */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type Doc = { [key: string]: Json };

export type PolicyKind = "identity" | "trust" | "resource" | "boundary" | "session" | "scp";

export type Statement = {
  Sid?: string;
  Effect: "Allow" | "Deny";
  Action?: string[];
  NotAction?: string[];
  Resource?: string[];
  NotResource?: string[];
  Principal?: Json;
  NotPrincipal?: Json;
  Condition?: Record<string, Record<string, string[]>>;
};

export type Policy = { kind: PolicyKind; name: string; statements: Statement[] };

export type ContextValue = string | string[] | boolean | number;

export type Request = {
  action: string;
  resource: string;
  /** ARN of the caller, e.g. arn:aws:iam::111122223333:role/PokedexApiRole, a service principal, or a federated provider ARN. */
  principal?: string;
  /** Condition context keys available to the request (aws:SourceIp, sts:ExternalId, aws:PrincipalTag/team …). */
  context?: Record<string, ContextValue>;
};

export type Step = { stage: string; outcome: "allow" | "deny" | "skip"; sid?: string; policy?: string; note: string };

export type Decision = {
  decision: "allow" | "explicitDeny" | "implicitDeny";
  steps: Step[];
};

export const ACCOUNT = "111122223333";
export const REGION = "ap-south-1";
export const TABLE_ARN = `arn:aws:dynamodb:${REGION}:${ACCOUNT}:table/alola-pokedex`;
export const BUCKET_ARN = "arn:aws:s3:::alola-pokedex-media";

const asList = (v: Json | undefined): string[] | undefined => {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) return v.map((x) => String(x));
  return [String(v)];
};

const isObj = (v: unknown): v is Doc => Boolean(v) && typeof v === "object" && !Array.isArray(v);

// ---------------------------------------------------------------------------
// Validation (what IAM rejects with MalformedPolicyDocument)
// ---------------------------------------------------------------------------
const ACTION_RE = /^(\*|[a-zA-Z0-9-]+:[a-zA-Z0-9*?]+)$/;
const ARN_RE = /^(\*|arn:[a-z*-]*:[a-z0-9*-]*:[a-z0-9*-]*:[0-9*]*:.+)$/;

const OPERATORS = new Set([
  "StringEquals", "StringNotEquals", "StringEqualsIgnoreCase", "StringNotEqualsIgnoreCase", "StringLike", "StringNotLike",
  "NumericEquals", "NumericNotEquals", "NumericLessThan", "NumericLessThanEquals", "NumericGreaterThan", "NumericGreaterThanEquals",
  "DateEquals", "DateNotEquals", "DateLessThan", "DateLessThanEquals", "DateGreaterThan", "DateGreaterThanEquals",
  "Bool", "BinaryEquals", "IpAddress", "NotIpAddress", "ArnEquals", "ArnLike", "ArnNotEquals", "ArnNotLike", "Null",
]);

export function splitOperator(op: string): { set: "ForAllValues" | "ForAnyValue" | null; base: string; ifExists: boolean } | null {
  let set: "ForAllValues" | "ForAnyValue" | null = null;
  let rest = op;
  if (rest.startsWith("ForAllValues:")) { set = "ForAllValues"; rest = rest.slice("ForAllValues:".length); }
  else if (rest.startsWith("ForAnyValue:")) { set = "ForAnyValue"; rest = rest.slice("ForAnyValue:".length); }
  const ifExists = rest.endsWith("IfExists");
  const base = ifExists ? rest.slice(0, -"IfExists".length) : rest;
  if (!OPERATORS.has(base)) return null;
  return { set, base, ifExists };
}

/**
 * Validates a policy document. Returns null when it is well-formed, otherwise the message IAM
 * would put in its MalformedPolicyDocument error (or close to it).
 */
export function validatePolicy(doc: unknown, kind: PolicyKind): string | null {
  if (!isObj(doc)) return "Syntax errors in policy.";
  if (doc.Version === undefined) return "No Version: IAM would accept this document but read it as the 2008-10-17 language, where policy variables like ${aws:username} are plain text. Add Version: \"2012-10-17\".";
  if (doc.Version !== "2012-10-17" && doc.Version !== "2008-10-17") return `The policy must contain a valid version string (got ${JSON.stringify(doc.Version)}). Use "2012-10-17".`;
  const raw = doc.Statement;
  const statements = Array.isArray(raw) ? raw : raw !== undefined ? [raw] : [];
  if (statements.length === 0) return "Policy document must contain at least one Statement.";
  const principalRequired = kind === "trust" || kind === "resource";
  for (const s of statements) {
    if (!isObj(s)) return "Syntax errors in policy: each Statement must be an object.";
    const sid = s.Sid !== undefined ? ` (statement ${JSON.stringify(s.Sid)})` : "";
    if (s.Sid !== undefined && !/^[A-Za-z0-9]+$/.test(String(s.Sid))) return `Statement IDs (SID) must be alpha-numeric${sid}.`;
    if (s.Effect !== "Allow" && s.Effect !== "Deny") return `Effect must be "Allow" or "Deny"${sid}.`;
    const hasAction = s.Action !== undefined, hasNotAction = s.NotAction !== undefined;
    if (!hasAction && !hasNotAction) return `Policy statement must contain actions${sid}.`;
    if (hasAction && hasNotAction) return `Policy statement cannot have both Action and NotAction${sid}.`;
    for (const a of asList((s.Action ?? s.NotAction) as Json) ?? []) {
      if (!ACTION_RE.test(a)) return `Actions/Conditions must be prefaced by a vendor, e.g., iam, sdk, sqs, etc.: "${a}" is not a valid action. Write it as service:Action, like "dynamodb:GetItem".`;
    }
    const hasRes = s.Resource !== undefined, hasNotRes = s.NotResource !== undefined;
    if (principalRequired) {
      if (s.Principal === undefined && s.NotPrincipal === undefined) return `Policy statement must contain a Principal${sid}: who is allowed to assume the role (a Service, an AWS account or role ARN, or a Federated provider).`;
      if (kind === "trust" && (hasRes || hasNotRes)) return `Has prohibited field Resource${sid}: a trust policy is attached to the role, so the role is the resource.`;
      const p = s.Principal ?? s.NotPrincipal;
      if (p !== "*" && !isObj(p)) return `Invalid principal in policy${sid}. Use "*" or an object like { "Service": "lambda.amazonaws.com" }.`;
      if (isObj(p)) {
        for (const [k, v] of Object.entries(p)) {
          if (!["AWS", "Service", "Federated", "CanonicalUser"].includes(k)) return `Invalid principal in policy${sid}: "${k}" is not a principal type (AWS, Service, Federated).`;
          for (const id of asList(v) ?? []) {
            if (k === "AWS" && id !== "*" && !/^\d{12}$/.test(id) && !/^arn:aws:(iam|sts)::\d{12}:/.test(id)) return `Invalid principal in policy${sid}: "${id}". Use an account ID, an IAM ARN like arn:aws:iam::444455556666:root, or "*".`;
            if (k === "Service" && !/^[a-z0-9.-]+\.amazonaws\.com$/.test(id)) return `Invalid principal in policy${sid}: "${id}" is not a service principal (they look like lambda.amazonaws.com).`;
            if (k === "Federated" && !/^(arn:aws:iam::\d{12}:(oidc-provider|saml-provider)\/.+|cognito-identity\.amazonaws\.com|www\.amazon\.com|graph\.facebook\.com|accounts\.google\.com)$/.test(id)) return `Invalid principal in policy${sid}: "${id}" is not an identity provider ARN.`;
          }
        }
      }
    } else {
      if (s.Principal !== undefined || s.NotPrincipal !== undefined) return `Has prohibited field Principal${sid}: an identity-based policy is attached to a principal, so it never names one. Principal belongs in trust and resource policies.`;
      if (!hasRes && !hasNotRes) return `Policy statement must contain resources${sid}.`;
      if (hasRes && hasNotRes) return `Policy statement cannot have both Resource and NotResource${sid}.`;
      for (const r of asList((s.Resource ?? s.NotResource) as Json) ?? []) {
        if (!ARN_RE.test(r)) return `Resource ${r} must be in ARN format or "*"${sid}. A table is arn:aws:dynamodb:<region>:<account-id>:table/<name>.`;
      }
    }
    if (s.Condition !== undefined) {
      if (!isObj(s.Condition)) return `Syntax errors in policy: Condition must be an object${sid}.`;
      for (const [op, block] of Object.entries(s.Condition)) {
        if (!splitOperator(op)) return `Invalid condition operator "${op}"${sid}. Operators look like StringEquals, ArnLike, Bool or ForAllValues:StringEquals.`;
        if (!isObj(block)) return `Condition "${op}" must map condition keys to values${sid}.`;
        for (const key of Object.keys(block)) if (!/^[A-Za-z0-9.:_/${}*-]+$/.test(key) || !key.includes(":")) return `"${key}" is not a condition key${sid}. Keys look like aws:SourceIp or dynamodb:LeadingKeys.`;
      }
    }
  }
  return null;
}

/** Normalises a validated document into statements with list-valued fields. */
export function toPolicy(doc: Doc, kind: PolicyKind, name: string = kind): Policy {
  const raw = doc.Statement;
  const list = (Array.isArray(raw) ? raw : [raw]).filter(isObj);
  return {
    kind,
    name,
    statements: list.map((s) => ({
      Sid: s.Sid === undefined ? undefined : String(s.Sid),
      Effect: s.Effect as "Allow" | "Deny",
      Action: asList(s.Action),
      NotAction: asList(s.NotAction),
      Resource: asList(s.Resource),
      NotResource: asList(s.NotResource),
      Principal: s.Principal,
      NotPrincipal: s.NotPrincipal,
      Condition: isObj(s.Condition)
        ? Object.fromEntries(Object.entries(s.Condition).map(([op, block]) => [op, Object.fromEntries(Object.entries(block as Doc).map(([k, v]) => [k, asList(v) ?? []]))]))
        : undefined,
    })),
  };
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------
const escapeRe = (s: string) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
const globRe = (pattern: string, flags = "") => new RegExp("^" + escapeRe(pattern).replace(/\*/g, ".*").replace(/\?/g, ".") + "$", flags);

/** IAM action matching is case-insensitive. */
export const actionMatches = (pattern: string, action: string) => globRe(pattern, "i").test(action);

/** ARN matching: * and ? match within the ARN; comparison is case-sensitive except for the service/partition parts. */
export const arnMatches = (pattern: string, arn: string) => {
  if (pattern === "*") return true;
  return globRe(pattern).test(arn);
};

/** Substitutes ${key} policy variables from the request context. Unknown variables stay as text (IAM leaves them unreplaced → no match). */
export function substitute(value: string, context: Record<string, ContextValue> = {}): string {
  return value.replace(/\$\{([^}]+)\}/g, (whole, key: string) => {
    if (key === "*" || key === "?" || key === "$") return key;
    const v = lookup(context, key);
    if (v === undefined) return whole;
    return Array.isArray(v) ? String(v[0] ?? whole) : String(v);
  });
}

function lookup(context: Record<string, ContextValue>, key: string): ContextValue | undefined {
  const want = key.toLowerCase();
  for (const [k, v] of Object.entries(context)) if (k.toLowerCase() === want) return v;
  return undefined;
}

function principalMatches(p: Json | undefined, principal: string | undefined): boolean {
  if (p === undefined) return true;
  if (p === "*") return true;
  if (!isObj(p)) return false;
  if (!principal) return false;
  for (const [type, v] of Object.entries(p)) {
    for (const id of asList(v) ?? []) {
      if (id === "*") return true;
      if (type === "AWS") {
        const acct = /^\d{12}$/.test(id) ? id : id.match(/^arn:aws:iam::(\d{12}):root$/)?.[1];
        if (acct) {
          // Account principal: any IAM principal in that account (subject to its own identity policy).
          if (principal.match(/^arn:aws:(iam|sts)::(\d{12}):/)?.[2] === acct) return true;
        } else if (id === principal) return true;
        // Role ARN also matches its sessions.
        const role: RegExpMatchArray | null = id.match(/^arn:aws:iam::(\d{12}):role\/(.+)$/);
        if (role && principal === `arn:aws:sts::${role[1]}:assumed-role/${role[2]}`) return true;
        if (role && principal.startsWith(`arn:aws:sts::${role[1]}:assumed-role/${role[2]}/`)) return true;
      } else if (id === principal) return true;
    }
  }
  return false;
}

function compare(base: string, expected: string[], actual: string[], context: Record<string, ContextValue>, set: "ForAllValues" | "ForAnyValue" | null): boolean {
  const exp = expected.map((e) => substitute(e, context));
  const one = (a: string): boolean => {
    switch (base) {
      case "StringEquals": return exp.some((e) => e === a);
      case "StringNotEquals": return !exp.some((e) => e === a);
      case "StringEqualsIgnoreCase": return exp.some((e) => e.toLowerCase() === a.toLowerCase());
      case "StringNotEqualsIgnoreCase": return !exp.some((e) => e.toLowerCase() === a.toLowerCase());
      case "StringLike": return exp.some((e) => globRe(e).test(a));
      case "StringNotLike": return !exp.some((e) => globRe(e).test(a));
      case "ArnEquals": case "ArnLike": return exp.some((e) => arnMatches(e, a));
      case "ArnNotEquals": case "ArnNotLike": return !exp.some((e) => arnMatches(e, a));
      case "Bool": return exp.some((e) => e.toLowerCase() === a.toLowerCase());
      case "NumericEquals": return exp.some((e) => Number(e) === Number(a));
      case "NumericNotEquals": return !exp.some((e) => Number(e) === Number(a));
      case "NumericLessThan": return exp.some((e) => Number(a) < Number(e));
      case "NumericLessThanEquals": return exp.some((e) => Number(a) <= Number(e));
      case "NumericGreaterThan": return exp.some((e) => Number(a) > Number(e));
      case "NumericGreaterThanEquals": return exp.some((e) => Number(a) >= Number(e));
      case "DateEquals": return exp.some((e) => Date.parse(e) === Date.parse(a));
      case "DateNotEquals": return !exp.some((e) => Date.parse(e) === Date.parse(a));
      case "DateLessThan": return exp.some((e) => Date.parse(a) < Date.parse(e));
      case "DateLessThanEquals": return exp.some((e) => Date.parse(a) <= Date.parse(e));
      case "DateGreaterThan": return exp.some((e) => Date.parse(a) > Date.parse(e));
      case "DateGreaterThanEquals": return exp.some((e) => Date.parse(a) >= Date.parse(e));
      case "IpAddress": return exp.some((e) => inCidr(a, e));
      case "NotIpAddress": return !exp.some((e) => inCidr(a, e));
      case "BinaryEquals": return exp.some((e) => e === a);
      default: return false;
    }
  };
  if (set === "ForAllValues") return actual.every(one);
  if (set === "ForAnyValue") return actual.some(one);
  // Single-valued operator against a multivalued key: IAM evaluates it as false.
  if (actual.length > 1) return false;
  return actual.length === 1 && one(actual[0]);
}

function inCidr(ip: string, cidr: string): boolean {
  const [net, bitsRaw] = cidr.split("/");
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw);
  const toInt = (s: string) => s.split(".").reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip) || !/^\d+\.\d+\.\d+\.\d+$/.test(net)) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (toInt(ip) & mask) === (toInt(net) & mask);
}

/** True when every condition block in the statement holds for the request. */
export function conditionsHold(s: Statement, context: Record<string, ContextValue> = {}): boolean {
  if (!s.Condition) return true;
  for (const [op, block] of Object.entries(s.Condition)) {
    const parsed = splitOperator(op);
    if (!parsed) return false;
    for (const [key, expected] of Object.entries(block)) {
      const raw = lookup(context, key);
      const present = raw !== undefined && !(Array.isArray(raw) && raw.length === 0);
      if (parsed.base === "Null") {
        const wantMissing = expected[0]?.toLowerCase() === "true";
        if (present === wantMissing) return false;
        continue;
      }
      if (!present) {
        // Missing key: IfExists passes, ForAllValues passes (vacuous), everything else fails —
        // except negated operators, which are true when the key is absent.
        if (parsed.ifExists || parsed.set === "ForAllValues") continue;
        if (/^(StringNot|ArnNot|NotIp|NumericNot|DateNot)/.test(parsed.base)) continue;
        return false;
      }
      const actual = Array.isArray(raw) ? raw.map(String) : [String(raw)];
      if (!compare(parsed.base, expected, actual, context, parsed.set)) return false;
    }
  }
  return true;
}

/** True when the statement's Action/Resource/Principal/Condition all apply to the request. */
export function statementApplies(s: Statement, req: Request): boolean {
  const context = req.context ?? {};
  if (s.Action && !s.Action.some((a) => actionMatches(a, req.action))) return false;
  if (s.NotAction && s.NotAction.some((a) => actionMatches(a, req.action))) return false;
  if (s.Resource && !s.Resource.some((r) => arnMatches(substitute(r, context), req.resource))) return false;
  if (s.NotResource && s.NotResource.some((r) => arnMatches(substitute(r, context), req.resource))) return false;
  if (s.Principal !== undefined && !principalMatches(s.Principal, req.principal)) return false;
  if (s.NotPrincipal !== undefined && principalMatches(s.NotPrincipal, req.principal)) return false;
  return conditionsHold(s, context);
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------
const label = (s: Statement, i: number) => s.Sid ?? `statement ${i + 1}`;

/**
 * Evaluates a request against every policy that applies, in the order the AWS enforcement
 * code uses. `steps` explains the decision, for the simulator output and the decision explorer.
 */
export function evaluate(req: Request, policies: Policy[]): Decision {
  const steps: Step[] = [];
  const matching = (kind: PolicyKind, effect: "Allow" | "Deny") =>
    policies
      .filter((p) => p.kind === kind)
      .flatMap((p) => p.statements.map((s, i) => ({ p, s, i })))
      .filter(({ s }) => s.Effect === effect && statementApplies(s, req));

  // 1. Any explicit deny, anywhere, ends the evaluation.
  for (const kind of ["scp", "resource", "identity", "boundary", "session"] as PolicyKind[]) {
    const denies = matching(kind, "Deny");
    if (denies.length) {
      const { p, s, i } = denies[0];
      steps.push({ stage: "Explicit deny", outcome: "deny", sid: label(s, i), policy: p.name, note: `${p.name} denies ${req.action} on this resource.` });
      return { decision: "explicitDeny", steps };
    }
  }
  steps.push({ stage: "Explicit deny", outcome: "skip", note: "No Deny statement applies." });

  // 2. SCPs: must allow when the account is in an organisation with SCPs.
  if (policies.some((p) => p.kind === "scp")) {
    const allows = matching("scp", "Allow");
    if (!allows.length) {
      steps.push({ stage: "SCP", outcome: "deny", note: "No SCP statement allows the action, so the organisation blocks it." });
      return { decision: "implicitDeny", steps };
    }
    steps.push({ stage: "SCP", outcome: "allow", sid: label(allows[0].s, allows[0].i), policy: allows[0].p.name, note: "An SCP allows the action; evaluation continues." });
  }

  // 3. Resource-based policy: in the same account an allow for the principal is enough (except role trust and KMS, modelled as "resource" too).
  const resourceAllows = matching("resource", "Allow");
  const trustAllows = matching("trust", "Allow");
  if (trustAllows.length) {
    steps.push({ stage: "Trust policy", outcome: "allow", sid: label(trustAllows[0].s, trustAllows[0].i), policy: trustAllows[0].p.name, note: "The role's trust policy allows this principal to assume it." });
  } else if (policies.some((p) => p.kind === "trust")) {
    steps.push({ stage: "Trust policy", outcome: "deny", note: "No trust-policy statement allows this principal, so STS refuses the AssumeRole call." });
    return { decision: "implicitDeny", steps };
  }
  if (resourceAllows.length) {
    steps.push({ stage: "Resource policy", outcome: "allow", sid: label(resourceAllows[0].s, resourceAllows[0].i), policy: resourceAllows[0].p.name, note: "The resource's own policy allows the principal — that alone is enough within one account." });
    return { decision: "allow", steps };
  }

  // 4. Identity-based policies.
  const idAllows = matching("identity", "Allow");
  if (!idAllows.length && !trustAllows.length) {
    steps.push({ stage: "Identity policy", outcome: "deny", note: `No statement allows ${req.action} on ${req.resource}: implicit deny.` });
    return { decision: "implicitDeny", steps };
  }
  if (idAllows.length) steps.push({ stage: "Identity policy", outcome: "allow", sid: label(idAllows[0].s, idAllows[0].i), policy: idAllows[0].p.name, note: "An identity policy allows the action." });

  // 5. Permissions boundary.
  if (policies.some((p) => p.kind === "boundary")) {
    const allows = matching("boundary", "Allow");
    if (!allows.length) {
      steps.push({ stage: "Permissions boundary", outcome: "deny", note: "The boundary does not allow the action, so the identity policy's allow is capped." });
      return { decision: "implicitDeny", steps };
    }
    steps.push({ stage: "Permissions boundary", outcome: "allow", sid: label(allows[0].s, allows[0].i), policy: allows[0].p.name, note: "The boundary also allows it." });
  }

  // 6. Session policy.
  if (policies.some((p) => p.kind === "session")) {
    const allows = matching("session", "Allow");
    if (!allows.length) {
      steps.push({ stage: "Session policy", outcome: "deny", note: "The session policy passed to AssumeRole does not allow the action." });
      return { decision: "implicitDeny", steps };
    }
    steps.push({ stage: "Session policy", outcome: "allow", sid: label(allows[0].s, allows[0].i), policy: allows[0].p.name, note: "The session policy allows it too." });
  }

  return { decision: "allow", steps };
}

export const allowed = (req: Request, policies: Policy[]) => evaluate(req, policies).decision === "allow";

/** Parses a JSON policy string (or object) the way IAM does, returning the document or an error message. */
export function parsePolicyJson(input: unknown): { doc: Doc } | { error: string } {
  if (isObj(input)) return { doc: input };
  if (typeof input !== "string") return { error: "Policy documents are passed as a JSON string: JSON.stringify(policy)." };
  try {
    const doc = JSON.parse(input);
    return isObj(doc) ? { doc } : { error: "Syntax errors in policy." };
  } catch {
    return { error: "Syntax errors in policy: the document is not valid JSON." };
  }
}
