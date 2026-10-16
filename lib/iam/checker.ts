/**
 * Checks Learn IAM practice code without running it: acorn parses the source, the literal
 * arguments of `new XCommand({...})` are evaluated (including JSON.stringify of a policy
 * object), the policy documents inside are validated the way IAM would, and test requests are
 * run through the evaluation logic in policy.ts. Each quest's rule returns either the error
 * IAM or STS would send (MalformedPolicyDocument, ValidationError, AccessDenied, …) or a
 * simulated response.
 *
 * Keep this file free of path aliases and JSX: scripts/check-iam-unit.mjs imports it directly.
 */
import { parse } from "acorn";
import {
  ACCOUNT,
  BUCKET_ARN,
  REGION,
  TABLE_ARN,
  allowed,
  evaluate,
  parsePolicyJson,
  toPolicy,
  validatePolicy,
  type ContextValue,
  type Doc,
  type Policy,
  type PolicyKind,
} from "./policy.ts";

export type CheckResult = {
  success: boolean;
  message: string;
  /** The IAM/STS error code the real API would return, when there is one. */
  error?: string;
  /** Simulated response (or a summary of several) on success. */
  data?: unknown;
};

type AnyNode = { type: string; [key: string]: unknown };

const UNKNOWN = Symbol("unknown");
type Value = unknown;

function walk(node: unknown, visit: (n: AnyNode) => void): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((n) => walk(n, visit));
    return;
  }
  const n = node as AnyNode;
  if (typeof n.type === "string") visit(n);
  for (const [k, v] of Object.entries(n)) {
    if (k === "loc" || k === "start" || k === "end") continue;
    if (v && typeof v === "object") walk(v, visit);
  }
}

class Program {
  ast: AnyNode;
  consts = new Map<string, AnyNode>();
  /** Object-literal keys written twice (the later one silently wins in JavaScript). */
  duplicateKeys = new Set<string>();

  constructor(code: string) {
    this.ast = parse(code, { ecmaVersion: "latest", sourceType: "module" }) as unknown as AnyNode;
    walk(this.ast, (n) => {
      if (n.type === "VariableDeclarator") {
        const id = n.id as AnyNode;
        if (id.type === "Identifier" && n.init) this.consts.set(id.name as string, n.init as AnyNode);
      }
    });
  }

  /** Evaluates literals, object/array literals, arithmetic, template strings, JSON.stringify and const references. */
  value(node: AnyNode | null | undefined, depth = 0): Value {
    if (!node || depth > 20) return UNKNOWN;
    switch (node.type) {
      case "Literal":
        return node.value;
      case "TemplateLiteral": {
        const quasis = node.quasis as AnyNode[];
        const exprs = node.expressions as AnyNode[];
        let out = "";
        for (let i = 0; i < quasis.length; i++) {
          out += (quasis[i].value as { cooked: string }).cooked ?? "";
          if (i < exprs.length) {
            const v = this.value(exprs[i], depth + 1);
            if (v === UNKNOWN || (v && typeof v === "object")) out += exprs[i].type === "Identifier" ? `{${exprs[i].name as string}}` : "{…}";
            else out += String(v);
          }
        }
        return out;
      }
      case "Identifier": {
        if (node.name === "undefined") return undefined;
        const init = this.consts.get(node.name as string);
        return init ? this.value(init, depth + 1) : UNKNOWN;
      }
      case "UnaryExpression": {
        const v = this.value(node.argument as AnyNode, depth + 1);
        if (typeof v !== "number" && typeof v !== "boolean") return UNKNOWN;
        if (node.operator === "-") return -Number(v);
        if (node.operator === "+") return +Number(v);
        if (node.operator === "!") return !v;
        return UNKNOWN;
      }
      case "BinaryExpression": {
        const a = this.value(node.left as AnyNode, depth + 1);
        const b = this.value(node.right as AnyNode, depth + 1);
        if (node.operator === "+" && (typeof a === "string" || typeof b === "string") && a !== UNKNOWN && b !== UNKNOWN) return String(a) + String(b);
        if (typeof a !== "number" || typeof b !== "number") return UNKNOWN;
        switch (node.operator) {
          case "+": return a + b;
          case "-": return a - b;
          case "*": return a * b;
          case "/": return a / b;
          case "**": return a ** b;
          default: return UNKNOWN;
        }
      }
      case "ArrayExpression":
        return (node.elements as (AnyNode | null)[]).map((e) => (e ? this.value(e, depth + 1) : undefined));
      case "ObjectExpression": {
        const out: Record<string, Value> = {};
        const seen = new Set<string>();
        for (const p of node.properties as AnyNode[]) {
          if (p.type === "SpreadElement") {
            const inner = this.value(p.argument as AnyNode, depth + 1);
            if (isObj(inner)) Object.assign(out, inner);
            continue;
          }
          if (p.type !== "Property") continue;
          const key = p.key as AnyNode;
          const name = p.computed ? this.value(key, depth + 1) : key.type === "Identifier" ? key.name : key.value;
          if (typeof name !== "string" && typeof name !== "number") continue;
          if (seen.has(String(name))) this.duplicateKeys.add(String(name));
          seen.add(String(name));
          out[String(name)] = this.value(p.value as AnyNode, depth + 1);
        }
        return out;
      }
      case "MemberExpression": {
        if (node.computed) return UNKNOWN;
        const obj = this.value(node.object as AnyNode, depth + 1);
        const prop = (node.property as AnyNode).name as string;
        if (isObj(obj) && prop in obj) return obj[prop];
        return UNKNOWN;
      }
      case "CallExpression": {
        const callee = node.callee as AnyNode;
        if (callee.type === "MemberExpression" && (callee.object as AnyNode).name === "JSON" && (callee.property as AnyNode).name === "stringify") {
          const v = this.value((node.arguments as AnyNode[])[0], depth + 1);
          return containsUnknown(v) ? UNKNOWN : JSON.stringify(v);
        }
        return UNKNOWN;
      }
      case "TSAsExpression":
      case "TSNonNullExpression":
        return this.value(node.expression as AnyNode, depth + 1);
      default:
        return UNKNOWN;
    }
  }

  /** Arguments (evaluated) of every `new Name(...)`. */
  news(name: string): Value[][] {
    const out: Value[][] = [];
    walk(this.ast, (n) => {
      if (n.type === "NewExpression" && (n.callee as AnyNode).type === "Identifier" && (n.callee as AnyNode).name === name) {
        out.push((n.arguments as AnyNode[]).map((a) => this.value(a)));
      }
    });
    return out;
  }

  has(type: string, test: (n: AnyNode) => boolean = () => true) {
    let found = false;
    walk(this.ast, (n) => {
      if (!found && n.type === type && test(n)) found = true;
    });
    return found;
  }

  mentions(name: string) {
    return this.has("Identifier", (n) => n.name === name);
  }
}

function containsUnknown(v: Value): boolean {
  if (v === UNKNOWN) return true;
  if (Array.isArray(v)) return v.some(containsUnknown);
  if (v && typeof v === "object") return Object.values(v).some(containsUnknown);
  return false;
}

type Obj = Record<string, Value>;
const isObj = (v: Value): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);

const ok = (message: string, data?: unknown): CheckResult => ({ success: true, message, data });
const fail = (message: string, error?: string): CheckResult => ({ success: false, message, error });
const meta = (httpStatusCode = 200) => ({ httpStatusCode, requestId: "4a93ceee-9966-11e1-b624-b1aEXAMPLE7c", attempts: 1 });
const isResult = (v: unknown): v is CheckResult => isObj(v) && typeof (v as CheckResult).success === "boolean";

/** One command of `name`, with a literal object as its input. */
function single(p: Program, name: string): Obj | CheckResult {
  const all = p.news(name);
  if (all.length === 0) return fail(`Create the request with new ${name}({ ... }).`);
  const input = all[all.length - 1][0];
  if (!isObj(input)) return fail(`Pass ${name} an object literal, like new ${name}({ RoleName: "…" }).`);
  return input;
}

const NAME_RE = /^[\w+=,.@-]+$/;

function needName(input: Obj, field: "RoleName" | "PolicyName" | "UserName", max = 64): CheckResult | null {
  const v = input[field];
  if (v === UNKNOWN) return fail(`Write the ${field} as a string.`);
  if (typeof v !== "string" || !v) return fail(`${field} is required.`, "ValidationError");
  if (v.length > max) return fail(`ValidationError: ${field} must be at most ${max} characters (got ${v.length}).`, "ValidationError");
  if (!NAME_RE.test(v)) return fail(`ValidationError: ${field} "${v}" can only contain letters, numbers and _+=,.@- — no spaces.`, "ValidationError");
  return null;
}

/** Reads and validates a policy document from a command input, returning the normalised policy or a MalformedPolicyDocument failure. */
function readPolicy(raw: Value, kind: PolicyKind, field: string, name: string = kind): { doc: Doc; policy: Policy } | CheckResult {
  if (raw === undefined) return fail(`Add ${field}: JSON.stringify(policy).`);
  if (raw === UNKNOWN) return fail(`The simulator can't read ${field}. Build the document from object literals and pass it as JSON.stringify(policy).`);
  if (isObj(raw)) return fail(`${field} must be a JSON string, not an object: ${field}: JSON.stringify(policy).`);
  const parsed = parsePolicyJson(raw);
  if ("error" in parsed) return fail(`MalformedPolicyDocument: ${parsed.error}`, "MalformedPolicyDocument");
  const problem = validatePolicy(parsed.doc, kind);
  if (problem?.startsWith("No Version:")) return fail(problem);
  if (problem) return fail(`MalformedPolicyDocument: ${problem}`, "MalformedPolicyDocument");
  return { doc: parsed.doc, policy: toPolicy(parsed.doc, kind, name) };
}

const statements = (policy: Policy) => policy.statements;
const listOf = (v: string[] | undefined) => v ?? [];

// ---------------------------------------------------------------------------
// The simulated account
// ---------------------------------------------------------------------------
const ROLE_ARN = (name: string) => `arn:aws:iam::${ACCOUNT}:role/${name}`;
const POLICY_ARN = (name: string) => `arn:aws:iam::${ACCOUNT}:policy/${name}`;
const INDEX_ARN = `${TABLE_ARN}/index/*`;
const TRAINER_SECRETS = `arn:aws:dynamodb:${REGION}:${ACCOUNT}:table/trainer-secrets`;
const AETHER = "444455556666";
export const BOUNDARY_ARN = POLICY_ARN("PokedexDeveloperBoundary");
export const OIDC_PROVIDER_ARN = `arn:aws:iam::${ACCOUNT}:oidc-provider/token.actions.githubusercontent.com`;
export const GITHUB_SUB = "repo:alola-pokedex/backend:ref:refs/heads/main";

const roleResponse = (name: string, trust: Doc, extra: Obj = {}) => ({
  $metadata: meta(),
  Role: {
    Path: "/",
    RoleName: name,
    RoleId: "AROA3XFRBF535EXAMPLE",
    Arn: ROLE_ARN(name),
    CreateDate: "2026-10-15T09:00:00Z",
    AssumeRolePolicyDocument: trust,
    MaxSessionDuration: 3600,
    ...extra,
  },
});

/** Runs a set of named requests through the policies and groups the results. */
function probe(policies: Policy[], cases: { name: string; action: string; resource: string; principal?: string; context?: Record<string, ContextValue> }[]) {
  const results = cases.map((c) => ({ ...c, decision: evaluate({ action: c.action, resource: c.resource, principal: c.principal, context: c.context }, policies).decision }));
  return {
    results,
    allowed: results.filter((r) => r.decision === "allow"),
    denied: results.filter((r) => r.decision !== "allow"),
  };
}

const pretty = (r: { action: string; resource: string; decision: string }) => `${r.action} on ${r.resource.replace(`arn:aws:dynamodb:${REGION}:${ACCOUNT}:`, "").replace("arn:aws:s3:::", "")}: ${r.decision === "allow" ? "Allowed" : r.decision === "explicitDeny" ? "Denied (explicit)" : "Denied (implicit)"}`;

// ---------------------------------------------------------------------------
// Quests
// ---------------------------------------------------------------------------
type Checker = (p: Program, code: string) => CheckResult;

const checks: Record<string, Checker> = {
  // Quest 1 — a well-formed identity policy for reading the table.
  "quest-1": (p) => {
    const input = single(p, "CreatePolicyCommand");
    if (isResult(input)) return input;
    const n = needName(input, "PolicyName", 128);
    if (n) return n;
    const read = readPolicy(input.PolicyDocument, "identity", "PolicyDocument", String(input.PolicyName));
    if (isResult(read)) return read;
    const { policy } = read;
    for (const s of statements(policy)) {
      if (s.Effect === "Allow" && listOf(s.Resource).includes("*")) return fail(`Resource "*" lets this policy read every table in the account. Point it at the Pokédex table: "${TABLE_ARN}".`);
      if (s.Effect === "Allow" && listOf(s.Action).some((a) => a === "*" || a === "dynamodb:*")) return fail("Action \"dynamodb:*\" would also allow deleting the table. The readers need dynamodb:GetItem and dynamodb:Query.");
    }
    const checks = probe([policy], [
      { name: "GetItem", action: "dynamodb:GetItem", resource: TABLE_ARN },
      { name: "Query", action: "dynamodb:Query", resource: TABLE_ARN },
    ]);
    if (checks.denied.length) return fail(`The policy is well-formed, but ${checks.denied.map(pretty).join("; ")}. Allow dynamodb:GetItem and dynamodb:Query on ${TABLE_ARN}.`);
    const excess = probe([policy], [
      { name: "another table", action: "dynamodb:GetItem", resource: TRAINER_SECRETS },
      { name: "another account", action: "dynamodb:GetItem", resource: `arn:aws:dynamodb:${REGION}:999988887777:table/alola-pokedex` },
      { name: "PutItem", action: "dynamodb:PutItem", resource: TABLE_ARN },
      { name: "DeleteItem", action: "dynamodb:DeleteItem", resource: TABLE_ARN },
    ]);
    if (excess.allowed.some((r) => r.name === "another table")) return fail(`The Resource pattern also matches trainer-secrets. Name the one table the readers need: "${TABLE_ARN}".`);
    if (excess.allowed.some((r) => r.name === "another account")) return fail("The Resource pattern matches tables in other accounts and Regions. Write the full ARN, account ID included.");
    if (excess.allowed.some((r) => r.name === "PutItem" || r.name === "DeleteItem")) return fail("This policy lets the readers write or delete items too. Reads only: dynamodb:GetItem and dynamodb:Query.");
    return ok("Policy created. GetItem and Query on alola-pokedex are allowed; writes, deletes and other tables are not.", {
      $metadata: meta(),
      Policy: {
        PolicyName: input.PolicyName,
        PolicyId: "ANPAJ2UCCR6DPCEXAMPLE",
        Arn: POLICY_ARN(String(input.PolicyName)),
        Path: "/",
        DefaultVersionId: "v1",
        AttachmentCount: 0,
        IsAttachable: true,
        CreateDate: "2026-10-15T09:00:00Z",
      },
      accessCheck: checks.results.map(pretty),
    });
  },

  // Quest 2 — a role for the Lambda function, not a user with an access key.
  "quest-2": (p) => {
    if (p.news("CreateAccessKeyCommand").length || p.news("CreateUserCommand").length)
      return fail("Long-term access keys would be copied into the function's configuration and live until someone remembers to rotate them. Lambda assumes a role instead: create one with CreateRoleCommand and a trust policy for lambda.amazonaws.com.");
    const input = single(p, "CreateRoleCommand");
    if (isResult(input)) return input;
    const n = needName(input, "RoleName");
    if (n) return n;
    const read = readPolicy(input.AssumeRolePolicyDocument, "trust", "AssumeRolePolicyDocument", "trust policy");
    if (isResult(read)) return read;
    const { doc, policy } = read;
    const allows = statements(policy).filter((s) => s.Effect === "Allow");
    for (const s of allows) {
      if (s.Principal === "*" || (isObj(s.Principal) && ([] as Value[]).concat(s.Principal.AWS as Value).includes("*")))
        return fail("Principal \"*\" means any AWS account on the internet may assume this role. Trust only the service that runs the function: { Service: \"lambda.amazonaws.com\" }.");
      if (isObj(s.Principal) && s.Principal.AWS !== undefined && s.Principal.Service === undefined)
        return fail("An AWS principal is for people and roles in an account. The function is run by the Lambda service, so trust the service principal: { Service: \"lambda.amazonaws.com\" }.");
      if (!listOf(s.Action).some((a) => a.toLowerCase() === "sts:assumerole"))
        return fail(`The only action a trust policy grants is sts:AssumeRole (got ${JSON.stringify(s.Action)}). Permissions for what the role can do go in its own policies, next quest.`);
      const extra = listOf(s.Action).find((a) => !/^sts:(AssumeRole|TagSession|SetSourceIdentity)$/i.test(a));
      if (extra) return fail(`"${extra}" does nothing in a trust policy: it only decides who may assume the role. Put the role's permissions in a permissions policy (next quest).`);
    }
    const assume = allowed({ action: "sts:AssumeRole", resource: ROLE_ARN(String(input.RoleName)), principal: "lambda.amazonaws.com" }, [policy]);
    if (!assume) return fail("Lambda still can't assume this role. Allow sts:AssumeRole for Principal { Service: \"lambda.amazonaws.com\" }.");
    const ms = input.MaxSessionDuration;
    if (ms !== undefined && (typeof ms !== "number" || ms < 3600 || ms > 43200)) return fail("ValidationError: MaxSessionDuration must be between 3600 and 43200 seconds (1 to 12 hours).", "ValidationError");
    return ok(`Role ${input.RoleName} created. Lambda will assume it and hand the function rotating temporary credentials — nothing to store, nothing to leak.`, roleResponse(String(input.RoleName), doc));
  },

  // Quest 3 — least privilege: exactly the calls the function makes.
  "quest-3": (p) => {
    const input = single(p, "PutRolePolicyCommand");
    if (isResult(input)) return input;
    if (input.RoleName !== "PokedexApiRole") return fail(`NoSuchEntity: the function's role is "PokedexApiRole" (got ${JSON.stringify(input.RoleName === UNKNOWN ? "a variable" : input.RoleName)}).`, "NoSuchEntity");
    const n = needName(input, "PolicyName", 128);
    if (n) return n;
    const read = readPolicy(input.PolicyDocument, "identity", "PolicyDocument", String(input.PolicyName));
    if (isResult(read)) return read;
    const { policy } = read;
    const needed = probe([policy], [
      { name: "GetItem", action: "dynamodb:GetItem", resource: TABLE_ARN },
      { name: "PutItem", action: "dynamodb:PutItem", resource: TABLE_ARN },
      { name: "Query", action: "dynamodb:Query", resource: TABLE_ARN },
      { name: "Query index", action: "dynamodb:Query", resource: `${TABLE_ARN}/index/by-type` },
    ]);
    const excess = probe([policy], [
      { name: "DeleteTable", action: "dynamodb:DeleteTable", resource: TABLE_ARN },
      { name: "DeleteItem", action: "dynamodb:DeleteItem", resource: TABLE_ARN },
      { name: "Scan", action: "dynamodb:Scan", resource: TABLE_ARN },
      { name: "other table", action: "dynamodb:GetItem", resource: TRAINER_SECRETS },
      { name: "S3", action: "s3:GetObject", resource: `${BUCKET_ARN}/sprites/0722-rowlet.png` },
    ]);
    if (excess.allowed.some((r) => r.name === "other table")) return fail(`Resource is too broad: the role can also read trainer-secrets. Scope it to the Pokédex table ("${TABLE_ARN}") and its indexes ("${INDEX_ARN}").`);
    if (excess.allowed.some((r) => r.name === "DeleteTable")) return fail("The function never deletes the table, but this policy lets it. Replace dynamodb:* with the four calls it makes: GetItem, PutItem and Query (on the table and its indexes).");
    if (excess.allowed.some((r) => r.name === "DeleteItem")) return fail("dynamodb:DeleteItem is allowed, and the function never deletes items. List only the actions it makes.");
    if (excess.allowed.some((r) => r.name === "Scan")) return fail("dynamodb:Scan is allowed. The function never scans — and a Scan permission can read every item in the table.");
    if (excess.allowed.some((r) => r.name === "S3")) return fail("This policy also grants S3 access. Keep it to DynamoDB.");
    if (needed.denied.length) return fail(`Too tight now: ${needed.denied.map(pretty).join("; ")}. The function queries the by-type index too, so include "${INDEX_ARN}" in Resource.`);
    return ok("Policy attached. 4 of 4 calls the function makes are allowed; DeleteTable, DeleteItem, Scan and other tables are not.", {
      $metadata: meta(),
      accessCheck: [...needed.results, ...excess.results].map(pretty),
    });
  },

  // Quest 4 — explicit deny on the right resource.
  "quest-4": (p) => {
    const input = single(p, "PutRolePolicyCommand");
    if (isResult(input)) return input;
    if (input.RoleName !== "PokedexMediaRole") return fail("NoSuchEntity: the media function's role is \"PokedexMediaRole\".", "NoSuchEntity");
    const n = needName(input, "PolicyName", 128);
    if (n) return n;
    const read = readPolicy(input.PolicyDocument, "identity", "PolicyDocument", String(input.PolicyName));
    if (isResult(read)) return read;
    const { policy } = read;
    const object = `${BUCKET_ARN}/sprites/0722-rowlet.png`;
    const r = probe([policy], [
      { name: "GetObject", action: "s3:GetObject", resource: object },
      { name: "PutObject", action: "s3:PutObject", resource: object },
      { name: "ListBucket", action: "s3:ListBucket", resource: BUCKET_ARN },
      { name: "DeleteObject", action: "s3:DeleteObject", resource: object },
      { name: "DeleteObjectVersion", action: "s3:DeleteObjectVersion", resource: object },
      { name: "DeleteBucket", action: "s3:DeleteBucket", resource: BUCKET_ARN },
    ]);
    const by = (name: string) => r.results.find((x) => x.name === name)!;
    if (by("DeleteObject").decision === "allow") {
      const deny = statements(policy).find((s) => s.Effect === "Deny");
      if (deny && listOf(deny.Resource).includes(BUCKET_ARN) && !listOf(deny.Resource).some((x) => x.startsWith(`${BUCKET_ARN}/`)))
        return fail(`The Deny names the bucket ARN, but objects have their own ARNs: "${BUCKET_ARN}/*". s3:DeleteObject acts on an object, so the Deny never matched and the Allow for s3:* won. Deny on "${BUCKET_ARN}/*".`);
      if (!deny) return fail("A function with s3:* can delete every sprite. Add a statement with Effect \"Deny\" for s3:DeleteObject (and s3:DeleteObjectVersion) on the bucket's objects — an explicit deny wins over any allow.");
      return fail("s3:DeleteObject is still allowed. Check the Deny's Action and Resource: it must match s3:DeleteObject on \"" + BUCKET_ARN + "/*\".");
    }
    if (by("DeleteObjectVersion").decision === "allow") return fail("Almost: with versioning on, a delete can also be s3:DeleteObjectVersion. Deny that too.");
    if (by("GetObject").decision !== "allow" || by("PutObject").decision !== "allow") return fail(`Now the function can't do its job: ${r.denied.filter((x) => ["GetObject", "PutObject"].includes(x.name)).map(pretty).join("; ")}. Keep the Allow; add the Deny beside it.`);
    if (by("ListBucket").decision !== "allow") return fail("s3:ListBucket on the bucket ARN itself (no /*) is needed for listings. Keep it allowed.");
    if (by("DeleteObject").decision !== "explicitDeny")
      return fail("Deletes are denied only because nothing allows them — that's least privilege, and it's good. This quest is about the other tool: an explicit Deny that still holds if someone widens the Allow to s3:* next year. Add the Deny back, on the object ARN.");
    const bucketDelete = by("DeleteBucket").decision === "allow";
    return ok(`Policy attached. Reads and writes are allowed; deletes hit an explicit deny${bucketDelete ? " — consider denying s3:DeleteBucket as well" : ""}.`, {
      $metadata: meta(),
      accessCheck: r.results.map(pretty),
      trace: evaluate({ action: "s3:DeleteObject", resource: object }, [policy]).steps,
    });
  },

  // Quest 5 — one policy per trainer, through a condition and a policy variable.
  "quest-5": (p) => {
    const input = single(p, "PutRolePolicyCommand");
    if (isResult(input)) return input;
    if (input.RoleName !== "TrainerAppRole") return fail("NoSuchEntity: the mobile app's role is \"TrainerAppRole\".", "NoSuchEntity");
    const n = needName(input, "PolicyName", 128);
    if (n) return n;
    const read = readPolicy(input.PolicyDocument, "identity", "PolicyDocument", String(input.PolicyName));
    if (isResult(read)) return read;
    const { doc, policy } = read;
    if (doc.Version !== "2012-10-17") return fail("MalformedPolicyDocument: policy variables like ${cognito-identity.amazonaws.com:sub} only work with Version \"2012-10-17\".", "MalformedPolicyDocument");
    const hau = "ap-south-1:0e7a1c1e-hau";
    const lillie = "ap-south-1:5b3d9f2a-lillie";
    const ctx = (me: string, keys: string[]) => ({ "cognito-identity.amazonaws.com:sub": me, "dynamodb:LeadingKeys": keys });
    for (const s of statements(policy)) {
      if (s.Effect === "Allow" && listOf(s.Action).some((a) => /^dynamodb:(Scan|\*)$/i.test(a) || a === "*"))
        return fail("dynamodb:Scan returns every item regardless of dynamodb:LeadingKeys, so a Scan permission leaks every trainer's box. Remove it (Query by partition key instead).");
      for (const [op, block] of Object.entries(s.Condition ?? {})) {
        if (op.startsWith("Null")) continue;
        if (Object.keys(block).some((k) => k.toLowerCase() === "dynamodb:leadingkeys") && !op.startsWith("ForAllValues:") && !op.startsWith("ForAnyValue:"))
          return fail(`dynamodb:LeadingKeys is a multivalued key (a BatchGetItem names many keys), so a single-valued "${op}" is false for every request that carries more than one. Use a set operator: "ForAllValues:${op}".`);
      }
    }
    const r = probe([policy], [
      { name: "own box", action: "dynamodb:Query", resource: TABLE_ARN, context: ctx(hau, [hau]) },
      { name: "own item", action: "dynamodb:GetItem", resource: TABLE_ARN, context: ctx(hau, [hau]) },
      { name: "own write", action: "dynamodb:UpdateItem", resource: TABLE_ARN, context: ctx(hau, [hau]) },
      { name: "Lillie's own box", action: "dynamodb:Query", resource: TABLE_ARN, context: ctx(lillie, [lillie]) },
      { name: "other box", action: "dynamodb:Query", resource: TABLE_ARN, context: ctx(hau, [lillie]) },
      { name: "mixed batch", action: "dynamodb:BatchGetItem", resource: TABLE_ARN, context: ctx(hau, [hau, lillie]) },
    ]);
    const by = (name: string) => r.results.find((x) => x.name === name)!;
    if (by("other box").decision === "allow") {
      const hasCond = statements(policy).some((s) => s.Condition);
      return fail(hasCond
        ? "Hau can still read Lillie's box. The condition has to compare the partition keys in the request (dynamodb:LeadingKeys) with the caller's own Cognito identity — a policy variable, not a fixed value."
        : "Without a Condition, any signed-in trainer can Query any partition key — Hau just read Lillie's box. Add a Condition that compares the request's partition keys (dynamodb:LeadingKeys, a multivalued key) with the caller's identity from the request context.");
    }
    if (by("mixed batch").decision === "allow") return fail("A BatchGetItem that mixes Hau's keys with Lillie's slipped through: ForAnyValue passes as long as one key is his. ForAllValues requires every key in the request to match.");
    if (by("Lillie's own box").decision !== "allow") {
      const fixed = JSON.stringify(doc).includes("0e7a1c1e-hau");
      return fail(fixed
        ? "Hau can read his box, but Lillie can't read hers — the identity is hard-coded. Use a policy variable so IAM fills in whoever is calling."
        : "Hau can read his box, but Lillie can't read hers. The variable in the condition isn't this caller's identity: trainers come through Cognito, so the key is cognito-identity.amazonaws.com:sub, not an IAM user name.");
    }
    if (["own box", "own item", "own write"].some((k) => by(k).decision !== "allow"))
      return fail(`Too tight: ${r.denied.filter((x) => x.name.startsWith("own")).map(pretty).join("; ")}. Trainers need Query, GetItem and UpdateItem on their own partition key.`);
    return ok("Policy attached. Each trainer reads and updates only the items whose partition key is their own identity.", {
      $metadata: meta(),
      accessCheck: r.results.map((x) => `${x.name}: ${x.decision === "allow" ? "Allowed" : "Denied"}`),
      substitution: { "${cognito-identity.amazonaws.com:sub}": hau },
    });
  },

  // Quest 6 — one customer managed policy instead of an AWS managed one (or six inline copies).
  "quest-6": (p) => {
    const attachInput = single(p, "AttachRolePolicyCommand");
    if (isResult(attachInput)) return attachInput;
    if (attachInput.RoleName !== "PokedexApiRole") return fail("NoSuchEntity: attach the policy to \"PokedexApiRole\".", "NoSuchEntity");
    const arn = attachInput.PolicyArn;
    if (typeof arn === "string" && arn.startsWith("arn:aws:iam::aws:policy/")) {
      const name = arn.slice("arn:aws:iam::aws:policy/".length);
      if (/Administrator|PowerUser/i.test(name)) return fail(`${name} grants far more than DynamoDB. AWS managed policies are a starting point for exploring, not a policy for a production function.`);
      return fail(`${name} is an AWS managed policy, written for every customer at once: it reaches every table in every Region and can't be edited. Create a customer managed policy scoped to alola-pokedex and attach that instead.`);
    }
    const created = p.news("CreatePolicyCommand");
    if (!created.length) {
      if (p.news("PutRolePolicyCommand").length) return fail("PutRolePolicy embeds an inline copy in one role — the thing that drifted six times. Create one customer managed policy with CreatePolicyCommand and attach it by ARN.");
      return fail("Create the shared policy first with CreatePolicyCommand({ PolicyName, PolicyDocument }), then attach it by ARN.");
    }
    const cp = created[created.length - 1][0];
    if (!isObj(cp)) return fail("Pass CreatePolicyCommand an object literal.");
    const n = needName(cp, "PolicyName", 128);
    if (n) return n;
    const read = readPolicy(cp.PolicyDocument, "identity", "PolicyDocument", String(cp.PolicyName));
    if (isResult(read)) return read;
    const { policy } = read;
    const r = probe([policy], [
      { name: "GetItem", action: "dynamodb:GetItem", resource: TABLE_ARN },
      { name: "PutItem", action: "dynamodb:PutItem", resource: TABLE_ARN },
      { name: "Query", action: "dynamodb:Query", resource: TABLE_ARN },
      { name: "DeleteTable", action: "dynamodb:DeleteTable", resource: TABLE_ARN },
      { name: "other table", action: "dynamodb:GetItem", resource: TRAINER_SECRETS },
    ]);
    const by = (name: string) => r.results.find((x) => x.name === name)!;
    if (by("other table").decision === "allow") return fail(`The managed policy must stay scoped to the Pokédex table ("${TABLE_ARN}"), not "*".`);
    if (by("DeleteTable").decision === "allow") return fail("The shared policy allows dynamodb:DeleteTable. Six functions would inherit it — list only the read/write actions they make.");
    if (["GetItem", "PutItem", "Query"].some((k) => by(k).decision !== "allow")) return fail(`The functions need ${r.denied.filter((x) => ["GetItem", "PutItem", "Query"].includes(x.name)).map((x) => x.name).join(", ")} on the table.`);
    const expected = POLICY_ARN(String(cp.PolicyName));
    if (arn === UNKNOWN) {
      if (!p.mentions("Arn") && !p.mentions("PolicyArn")) return fail(`Attach by ARN: PolicyArn: "${expected}" (or the Policy.Arn returned by CreatePolicy).`);
    } else if (arn !== expected) {
      return fail(`NoSuchEntity: Policy ${String(arn)} does not exist or is not attachable. The policy you created is "${expected}".`, "NoSuchEntity");
    }
    return ok(`${cp.PolicyName} created and attached to PokedexApiRole. Update it once with CreatePolicyVersion and every role that attaches it follows.`, {
      $metadata: meta(),
      Policy: { PolicyName: cp.PolicyName, Arn: expected, DefaultVersionId: "v1", AttachmentCount: 1, IsAttachable: true },
      role: { RoleName: "PokedexApiRole", AttachedManagedPolicies: 1, limit: "20 managed policies per role (adjustable to 25)" },
    });
  },

  // Quest 7 — cross-account trust with an external ID.
  "quest-7": (p) => {
    const create = p.news("CreateRoleCommand");
    const update = p.news("UpdateAssumeRolePolicyCommand");
    const input = (update.length ? update : create)[0]?.[0];
    if (!isObj(input)) return fail("Set the trust policy with new UpdateAssumeRolePolicyCommand({ RoleName, PolicyDocument }).");
    if (input.RoleName !== "AetherResearchRole") return fail("NoSuchEntity: the partner role is \"AetherResearchRole\".", "NoSuchEntity");
    const read = readPolicy(input.PolicyDocument ?? input.AssumeRolePolicyDocument, "trust", "PolicyDocument", "trust policy");
    if (isResult(read)) return read;
    const { doc, policy } = read;
    const everyone = statements(policy).some((s) => s.Effect === "Allow" && (s.Principal === "*" || (isObj(s.Principal) && ([] as Value[]).concat(s.Principal.AWS as Value).includes("*"))));
    if (everyone) return fail("Principal \"*\" with sts:AssumeRole makes this role assumable from any AWS account — IAM Access Analyzer would flag it as public. Name Aether's account (or its PokedexIngest role) as the Principal.");
    for (const s of statements(policy)) {
      for (const [op, block] of Object.entries(s.Condition ?? {})) {
        const ext = Object.entries(block).find(([k]) => k.toLowerCase() === "sts:externalid");
        if (ext && (ext[1].some((v) => v.includes("*") || v.includes("?")) || /Like/.test(op)))
          return fail("A pattern as the external ID defeats the point: another of Aether's customers could pick an ID that matches it. Compare the exact value with StringEquals.");
      }
    }
    const role = ROLE_ARN("AetherResearchRole");
    const aether = `arn:aws:iam::${AETHER}:role/PokedexIngest`;
    const stranger = "arn:aws:iam::999988887777:role/PokedexIngest";
    const r = probe([policy], [
      { name: "Aether with ID", action: "sts:AssumeRole", resource: role, principal: aether, context: { "sts:ExternalId": "aether-pokedex-2026" } },
      { name: "Aether without ID", action: "sts:AssumeRole", resource: role, principal: aether, context: {} },
      { name: "Aether wrong ID", action: "sts:AssumeRole", resource: role, principal: aether, context: { "sts:ExternalId": "aether-pokedex-2025" } },
      { name: "stranger", action: "sts:AssumeRole", resource: role, principal: stranger, context: { "sts:ExternalId": "aether-pokedex-2026" } },
    ]);
    const by = (name: string) => r.results.find((x) => x.name === name)!;
    if (by("stranger").decision === "allow") return fail("An account that isn't Aether's can assume the role. Trust exactly arn:aws:iam::444455556666:root.");
    if (by("Aether with ID").decision !== "allow") {
      const named = JSON.stringify(doc).includes(AETHER);
      return fail(named
        ? "AccessDenied: Aether's role can't assume AetherResearchRole even with the right external ID. Check the Principal (arn:aws:iam::444455556666:root), the Action (sts:AssumeRole) and the condition key spelling: \"sts:ExternalId\"."
        : "AccessDenied: User: arn:aws:iam::444455556666:role/PokedexIngest is not authorized to perform: sts:AssumeRole on resource: " + role + ". Trust Aether's account in the Principal.", "AccessDenied");
    }
    if (by("Aether without ID").decision === "allow" || by("Aether wrong ID").decision === "allow")
      return fail("Confused deputy: Aether's ingest tool serves many labs, so a rival lab could ask Aether to pull *your* table. Make the trust conditional on the external ID you agreed (the STS condition key for it is sts:ExternalId).");
    return ok("Trust updated. Aether's account can assume the role only when it presents the external ID; nobody else can.", {
      $metadata: meta(),
      accessCheck: r.results.map((x) => `${x.name}: ${x.decision === "allow" ? "Allowed" : "AccessDenied"}`),
      reminder: "Aether still needs an identity policy in 444455556666 allowing sts:AssumeRole on " + role + ".",
    });
  },

  // Quest 8 — AssumeRole with a valid duration and a session policy.
  "quest-8": (p) => {
    const input = single(p, "AssumeRoleCommand");
    if (isResult(input)) return input;
    const role = ROLE_ARN("PokedexAuditRole");
    if (input.RoleArn !== role) return fail(`AccessDenied: assume "${role}".`, "AccessDenied");
    const sn = input.RoleSessionName;
    if (typeof sn !== "string" || !sn) return fail("ValidationError: RoleSessionName is required. It shows up in CloudTrail as arn:aws:sts::…:assumed-role/PokedexAuditRole/<name>, so make it identify the job.", "ValidationError");
    if (sn.length < 2 || sn.length > 64 || !/^[\w+=,.@-]+$/.test(sn)) return fail(`ValidationError: RoleSessionName "${sn}" must be 2–64 characters of letters, numbers and _+=,.@-.`, "ValidationError");
    const d = input.DurationSeconds === undefined ? 3600 : input.DurationSeconds;
    const defaulted = input.DurationSeconds === undefined;
    if (typeof d !== "number") return fail("DurationSeconds is a number of seconds.");
    if (d < 900) return fail("ValidationError: DurationSeconds must be at least 900 seconds (15 minutes).", "ValidationError");
    if (d > 43200) return fail("ValidationError: DurationSeconds can never exceed 43200 seconds (12 hours), whatever the role allows.", "ValidationError");
    if (d > 3600) return fail(`ValidationError: The requested DurationSeconds exceeds the MaxSessionDuration set for this role. PokedexAuditRole allows 3600 seconds; ask for that, or raise the role's MaxSessionDuration if the job really needs longer.`, "ValidationError");
    const read = readPolicy(input.Policy, "session", "Policy", "session policy");
    if (isResult(read)) return read.message.startsWith("Add Policy") ? fail("The audit only reads, but PokedexAuditRole can also write. Pass a session Policy that allows only dynamodb:GetItem, Query and Scan — the session gets the intersection.") : read;
    const { policy } = read;
    const rolePolicy = toPolicy({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "dynamodb:*", Resource: [TABLE_ARN, INDEX_ARN] }] }, "identity", "PokedexAuditRole policy");
    const r = probe([rolePolicy, policy], [
      { name: "Scan", action: "dynamodb:Scan", resource: TABLE_ARN },
      { name: "Query", action: "dynamodb:Query", resource: TABLE_ARN },
      { name: "PutItem", action: "dynamodb:PutItem", resource: TABLE_ARN },
      { name: "DeleteItem", action: "dynamodb:DeleteItem", resource: TABLE_ARN },
    ]);
    const by = (name: string) => r.results.find((x) => x.name === name)!;
    if (by("PutItem").decision === "allow" || by("DeleteItem").decision === "allow") return fail("The session policy still allows writes. A session policy can only narrow the role's permissions — list the read actions only.");
    if (by("Scan").decision !== "allow" || by("Query").decision !== "allow") {
      if (!statements(policy).some((s) => s.Effect === "Allow")) return fail("A session policy with only Deny statements allows nothing: the session gets the intersection of the role's permissions and the session policy, and an empty allow-set is empty. Allow dynamodb:Scan and dynamodb:Query on the table.");
      return fail("The audit needs dynamodb:Scan and dynamodb:Query on the table; the session policy denies one of them.");
    }
    const expires = new Date(Date.UTC(2026, 9, 15, 9, 0, 0) + d * 1000).toISOString();
    return ok(`Session issued for ${d / 60} minutes${defaulted ? " (the default when DurationSeconds is omitted)" : ""}, read-only. Both the role's policies and the session policy must allow a call for it to succeed.`, {
      $metadata: meta(),
      Credentials: { AccessKeyId: "ASIAIOSFODNN7EXAMPLE", SecretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", SessionToken: "FwoGZXIvYXdzEBYaD…EXAMPLE", Expiration: expires },
      AssumedRoleUser: { AssumedRoleId: "AROA3XFRBF535EXAMPLE:" + sn, Arn: `arn:aws:sts::${ACCOUNT}:assumed-role/PokedexAuditRole/${sn}` },
      accessCheck: r.results.map(pretty),
    });
  },

  // Quest 9 — OIDC trust pinned to one repository.
  "quest-9": (p) => {
    const input = single(p, "CreateRoleCommand");
    if (isResult(input)) return input;
    const n = needName(input, "RoleName");
    if (n) return n;
    const read = readPolicy(input.AssumeRolePolicyDocument, "trust", "AssumeRolePolicyDocument", "trust policy");
    if (isResult(read)) return read;
    const { policy } = read;
    const dup = [...p.duplicateKeys].find((k) => /^(ForAllValues:|ForAnyValue:)?(String|Arn|Bool|Null)/.test(k));
    if (dup) return fail(`The Condition object has two "${dup}" keys. In a JavaScript object literal the second silently replaces the first, so one of your checks vanished before IAM ever saw it. Put both condition keys inside one "${dup}" block, or use a different operator for the second.`);
    const allows = statements(policy).filter((s) => s.Effect === "Allow");
    if (!allows.some((s) => isObj(s.Principal) && s.Principal.Federated !== undefined)) return fail("GitHub is an identity provider, not an AWS account. Trust it with Principal { Federated: \"" + OIDC_PROVIDER_ARN + "\" }.");
    if (!allows.some((s) => listOf(s.Action).some((a) => a.toLowerCase() === "sts:assumerolewithwebidentity")))
      return fail("A federated principal exchanges its token with sts:AssumeRoleWithWebIdentity, not sts:AssumeRole.");
    for (const s of allows) {
      for (const [op, block] of Object.entries(s.Condition ?? {})) {
        const sub = Object.entries(block).find(([k]) => k.toLowerCase() === "token.actions.githubusercontent.com:sub");
        if (sub && /^StringEquals/.test(op) && sub[1].some((v) => v.includes("*"))) return fail("StringEquals compares literally — the * in the sub pattern won't expand. Use StringLike for patterns.");
      }
    }
    const role = ROLE_ARN(String(input.RoleName));
    const tok = (sub: string, aud = "sts.amazonaws.com") => ({ "token.actions.githubusercontent.com:sub": sub, "token.actions.githubusercontent.com:aud": aud });
    const r = probe([policy], [
      { name: "main branch", action: "sts:AssumeRoleWithWebIdentity", resource: role, principal: OIDC_PROVIDER_ARN, context: tok(GITHUB_SUB) },
      { name: "feature branch", action: "sts:AssumeRoleWithWebIdentity", resource: role, principal: OIDC_PROVIDER_ARN, context: tok("repo:alola-pokedex/backend:ref:refs/heads/feature/new-sprites") },
      { name: "pull request", action: "sts:AssumeRoleWithWebIdentity", resource: role, principal: OIDC_PROVIDER_ARN, context: tok("repo:alola-pokedex/backend:pull_request") },
      { name: "environment", action: "sts:AssumeRoleWithWebIdentity", resource: role, principal: OIDC_PROVIDER_ARN, context: tok("repo:alola-pokedex/backend:environment:production") },
      { name: "other repo", action: "sts:AssumeRoleWithWebIdentity", resource: role, principal: OIDC_PROVIDER_ARN, context: tok("repo:team-rocket/backend:ref:refs/heads/main") },
      { name: "other audience", action: "sts:AssumeRoleWithWebIdentity", resource: role, principal: OIDC_PROVIDER_ARN, context: tok(GITHUB_SUB, "https://github.com/team-rocket") },
    ]);
    const by = (name: string) => r.results.find((x) => x.name === name)!;
    if (by("main branch").decision !== "allow") {
      if (by("environment").decision === "allow") return fail("Pinning to a GitHub environment is a good production pattern — but this workflow deploys on pushes to main and uses no environment, so its token's sub is repo:alola-pokedex/backend:ref:refs/heads/main. Match that.");
      return fail("Your own deploys would fail: a token for repo:alola-pokedex/backend on the main branch, with aud sts.amazonaws.com, must be allowed. Check the condition keys (token.actions.githubusercontent.com:sub / :aud) and the sub format: repo:<owner>/<repo>:ref:refs/heads/<branch>.");
    }
    if (by("other repo").decision === "allow") return fail("Any GitHub repository in the world can assume this role: the aud condition only proves the token was minted for AWS. Add a condition on the token's sub claim (token.actions.githubusercontent.com:sub) that names your repository and branch.");
    if (by("other audience").decision === "allow") return fail("Keep the audience check: StringEquals { \"token.actions.githubusercontent.com:aud\": \"sts.amazonaws.com\" } stops tokens minted for other services.");
    const branchPinned = by("feature branch").decision !== "allow" && by("pull request").decision !== "allow";
    return ok(`Role ${input.RoleName} created. Only workflows from alola-pokedex/backend${branchPinned ? " on main" : ""} can deploy — with a token that lives for minutes, not a key that lives for years.`, {
      $metadata: meta(),
      accessCheck: r.results.map((x) => `${x.name}: ${x.decision === "allow" ? "Allowed" : "AccessDenied"}`),
      ...(branchPinned ? {} : { note: "Any branch or pull request in the repository can deploy. Pin sub to ref:refs/heads/main (or an environment) for production." }),
    });
  },

  // Quest 10 — delegated role creation inside a permissions boundary.
  "quest-10": (p) => {
    const input = single(p, "PutRolePolicyCommand");
    if (isResult(input)) return input;
    if (input.RoleName !== "PokedexDeveloperRole") return fail("NoSuchEntity: the developers' role is \"PokedexDeveloperRole\".", "NoSuchEntity");
    const n = needName(input, "PolicyName", 128);
    if (n) return n;
    const read = readPolicy(input.PolicyDocument, "identity", "PolicyDocument", String(input.PolicyName));
    if (isResult(read)) return read;
    const { policy } = read;
    const devRole = ROLE_ARN("pokedex-thumbnails");
    const withB = { "iam:PermissionsBoundary": BOUNDARY_ARN };
    const r = probe([policy], [
      { name: "create with boundary", action: "iam:CreateRole", resource: devRole, context: withB },
      { name: "create without boundary", action: "iam:CreateRole", resource: devRole, context: {} },
      { name: "create with other boundary", action: "iam:CreateRole", resource: devRole, context: { "iam:PermissionsBoundary": POLICY_ARN("AnythingGoes") } },
      { name: "put policy with boundary", action: "iam:PutRolePolicy", resource: devRole, context: withB },
      { name: "attach with boundary", action: "iam:AttachRolePolicy", resource: devRole, context: withB },
      { name: "pass role", action: "iam:PassRole", resource: devRole, context: {} },
      { name: "remove boundary", action: "iam:DeleteRolePermissionsBoundary", resource: devRole, context: {} },
      { name: "admin role", action: "iam:CreateRole", resource: ROLE_ARN("OrganizationAccountAccessRole"), context: withB },
    ]);
    const by = (name: string) => r.results.find((x) => x.name === name)!;
    if (by("admin role").decision === "allow") return fail("Resource is too broad: developers could overwrite roles outside their prefix. Scope Resource to \"" + ROLE_ARN("pokedex-*") + "\".");
    if (by("create without boundary").decision === "allow") return fail("Privilege escalation: a developer can create a role with AdministratorAccess and pass it to a Lambda. Allow iam:CreateRole (and the policy-attaching actions) only when the request sets the team boundary — IAM exposes the boundary ARN of such requests as the condition key iam:PermissionsBoundary.");
    if (statements(policy).some((s) => s.Effect === "Allow" && listOf(s.Action).some((a) => a.toLowerCase() === "iam:deleterolepermissionsboundary")))
      return fail("iam:DeleteRolePermissionsBoundary is allowed — a developer could create a bounded role and then remove the boundary. Don't grant it (or deny it explicitly).");
    if (by("create with other boundary").decision === "allow") return fail("The condition must name the team boundary exactly: \"" + BOUNDARY_ARN + "\". Any other managed policy as a boundary could be one the developer wrote.");
    if (by("remove boundary").decision === "allow") return fail("iam:DeleteRolePermissionsBoundary is allowed — a developer could create a bounded role and then remove the boundary. Don't grant it (or deny it explicitly).");
    if (by("create with boundary").decision !== "allow" || by("put policy with boundary").decision !== "allow" || by("attach with boundary").decision !== "allow")
      return fail(`Too tight: ${r.denied.filter((x) => x.name.endsWith("with boundary")).map((x) => x.name).join(", ")} must be allowed, or developers can't create their roles at all.`);
    if (by("pass role").decision !== "allow") {
      const passCond = statements(policy).some((s) => s.Effect === "Allow" && listOf(s.Action).some((a) => a.toLowerCase() === "iam:passrole") && s.Condition);
      return fail(passCond
        ? "iam:PassRole can't carry the iam:PermissionsBoundary condition: a PassRole request has no boundary in its context, so the condition never matches and developers can't attach their roles to anything. Keep the boundary condition on CreateRole/PutRolePolicy/AttachRolePolicy and leave PassRole unconditional (scoped to pokedex-*)."
        : "Developers also need iam:PassRole on pokedex-* roles to hand a role to a Lambda function.");
    }
    return ok("Policy attached. Developers can create and configure pokedex-* roles, but only with the team boundary set — and never remove it.", {
      $metadata: meta(),
      accessCheck: r.results.map((x) => `${x.name}: ${x.decision === "allow" ? "Allowed" : "Denied"}`),
    });
  },

  // Quest 11 — ABAC: resource tag must equal principal tag.
  "quest-11": (p) => {
    const input = single(p, "PutRolePolicyCommand");
    if (isResult(input)) return input;
    if (input.RoleName !== "RegionTeamRole") return fail("NoSuchEntity: the shared role is \"RegionTeamRole\".", "NoSuchEntity");
    const n = needName(input, "PolicyName", 128);
    if (n) return n;
    const read = readPolicy(input.PolicyDocument, "identity", "PolicyDocument", String(input.PolicyName));
    if (isResult(read)) return read;
    const { doc, policy } = read;
    if (doc.Version !== "2012-10-17") return fail("MalformedPolicyDocument: policy variables need Version \"2012-10-17\".", "MalformedPolicyDocument");
    for (const s of statements(policy)) {
      for (const block of Object.values(s.Condition ?? {})) {
        for (const [k, v] of Object.entries(block)) {
          if (k.toLowerCase() === "aws:resourcetag/team" && v.some((x) => /^[a-z]+$/i.test(x)))
            return fail(`This works for one team only — "${v[0]}" is hard-coded. Compare the table's tag with the caller's own team tag instead, through a policy variable.`);
        }
      }
    }
    const table = (region: string) => `arn:aws:dynamodb:${REGION}:${ACCOUNT}:table/${region}-pokedex`;
    const ctx = (principal: string, resource: string) => ({ "aws:PrincipalTag/team": principal, "aws:ResourceTag/team": resource });
    const r = probe([policy], [
      { name: "Alola team → Alola table", action: "dynamodb:Query", resource: table("alola"), context: ctx("alola", "alola") },
      { name: "Galar team → Galar table", action: "dynamodb:Query", resource: table("galar"), context: ctx("galar", "galar") },
      { name: "Alola team → Galar table", action: "dynamodb:Query", resource: table("galar"), context: ctx("alola", "galar") },
      { name: "Galar team → Alola table", action: "dynamodb:PutItem", resource: table("alola"), context: ctx("galar", "alola") },
      { name: "untagged table", action: "dynamodb:Query", resource: table("paldea"), context: { "aws:PrincipalTag/team": "alola" } },
    ]);
    const by = (name: string) => r.results.find((x) => x.name === name)!;
    if (by("Alola team → Galar table").decision === "allow" || by("Galar team → Alola table").decision === "allow")
      return fail("A team can still read another team's table. The condition must compare the resource's team tag (aws:ResourceTag/team) with the caller's team tag (aws:PrincipalTag/team, as a policy variable).");
    if (by("Alola team → Alola table").decision !== "allow") return fail("The Alola team can't reach its own table. Check the condition key (aws:ResourceTag/team) and the tag name (team).");
    if (by("Galar team → Galar table").decision !== "allow") {
      const hard = JSON.stringify(doc).includes('"alola"');
      return fail(hard
        ? "This works for Alola only — the team is hard-coded. Replace \"alola\" with a policy variable that reads the caller's own team tag."
        : "The Galar team can't reach the galar-pokedex table. The condition should hold whenever the table's team tag equals the caller's team tag.");
    }
    if (by("untagged table").decision === "allow") return fail("An untagged table is readable by everyone. With StringEquals, a missing aws:ResourceTag/team should fail the condition — don't use …IfExists here.");
    return ok("Policy attached. Each team reaches exactly the tables tagged with its own team, with no per-team policies.", {
      $metadata: meta(),
      accessCheck: r.results.map((x) => `${x.name}: ${x.decision === "allow" ? "Allowed" : "Denied"}`),
    });
  },

  // Quest 12 — unused-access findings, and retire the leftover user.
  "quest-12": (p) => {
    const input = single(p, "CreateAnalyzerCommand");
    if (isResult(input)) return input;
    const name = input.analyzerName;
    if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9_.-]{0,254}$/.test(name)) return fail("ValidationException: analyzerName must start with a letter and use letters, numbers, _ . or - only.", "ValidationException");
    const type = input.type;
    if (type === "ACCOUNT" || type === "ORGANIZATION") return fail(`type "${type}" creates an external-access analyzer — it reports resources shared outside the account, and one already exists. Unused permissions need an unused-access analyzer.`);
    if (type === "ORGANIZATION_UNUSED_ACCESS") return fail("ORGANIZATION_UNUSED_ACCESS runs from the organisation's delegated administrator account. For this one account, use ACCOUNT_UNUSED_ACCESS.");
    if (type !== "ACCOUNT_UNUSED_ACCESS") return fail(`ValidationException: "${String(type === UNKNOWN ? "…" : type)}" is not an analyzer type (ACCOUNT, ORGANIZATION, ACCOUNT_UNUSED_ACCESS, ORGANIZATION_UNUSED_ACCESS).`, "ValidationException");
    const cfg = isObj(input.configuration) && isObj(input.configuration.unusedAccess) ? input.configuration.unusedAccess : undefined;
    const age = cfg?.unusedAccessAge;
    if (age !== undefined && (typeof age !== "number" || !Number.isInteger(age) || age < 1 || age > 365)) return fail("ValidationException: unusedAccessAge must be a whole number of days from 1 to 365.", "ValidationException");
    const window = typeof age === "number" ? age : 90;
    const keys = p.news("DeleteAccessKeyCommand").map((a) => a[0]).filter(isObj);
    const users = p.news("DeleteUserCommand").map((a) => a[0]).filter(isObj);
    if (!keys.length && !users.length) return fail("The analyzer is set up, but pokedex-api and its key are still there. Delete the access key (DeleteAccessKeyCommand) and then the user (DeleteUserCommand).");
    if (!keys.length) return fail("DeleteConflict: Cannot delete entity, must delete access keys first. Delete AKIAIOSFODNN7EXAMPLE with DeleteAccessKeyCommand before the user.", "DeleteConflict");
    const key = keys[keys.length - 1];
    if (key.UserName !== "pokedex-api") return fail(`NoSuchEntity: The user with name ${String(key.UserName === UNKNOWN ? "…" : key.UserName)} cannot be found. The leftover user is "pokedex-api".`, "NoSuchEntity");
    if (key.AccessKeyId !== "AKIAIOSFODNN7EXAMPLE") return fail(`NoSuchEntity: The Access Key with id ${String(key.AccessKeyId === UNKNOWN ? "…" : key.AccessKeyId)} cannot be found. The unused key is AKIAIOSFODNN7EXAMPLE.`, "NoSuchEntity");
    if (!users.length) return fail("The key is gone, but the user remains and someone can create a new key for it. Delete the user too: DeleteUserCommand({ UserName: \"pokedex-api\" }).");
    if (users[users.length - 1].UserName !== "pokedex-api") return fail("NoSuchEntity: delete the user named \"pokedex-api\".", "NoSuchEntity");
    return ok(`Review closed. Unused-access findings will list any role, key, password or permission unused for ${window} days; pokedex-api and its key no longer exist.`, {
      $metadata: meta(),
      analyzer: { arn: `arn:aws:access-analyzer:${REGION}:${ACCOUNT}:analyzer/${name}`, type: "ACCOUNT_UNUSED_ACCESS", unusedAccessAge: window },
      deleted: { AccessKeyId: "AKIAIOSFODNN7EXAMPLE", UserName: "pokedex-api" },
      firstFindings: [
        { resource: ROLE_ARN("PokedexImportRole"), findingType: "UnusedIAMRole", lastUsed: "never" },
        { resource: ROLE_ARN("PokedexApiRole"), findingType: "UnusedPermission", unused: ["dynamodb:BatchWriteItem"] },
      ],
    });
  },
};

export const checkedQuests = Object.keys(checks);

export function checkIamQuest(questId: string, code: string): CheckResult {
  const check = checks[questId];
  if (!check) return fail(`Unknown quest "${questId}".`);
  let program: Program;
  try {
    program = new Program(code);
  } catch (error) {
    return fail(`Syntax error: ${error instanceof Error ? error.message : "invalid JavaScript"}`);
  }
  try {
    return check(program, code);
  } catch (error) {
    return fail(`The simulator couldn't read this code: ${error instanceof Error ? error.message : String(error)}`);
  }
}
