// Unit test for Learn IAM: every starter must fail and every solution must pass, plus the
// lessons the checker and the policy evaluator must teach.
// Run: node --no-warnings --experimental-strip-types scripts/check-iam-unit.mjs
import { checkIamQuest, BOUNDARY_ARN } from "../lib/iam/checker.ts";
import { iamExercises } from "../lib/iam/exercises.ts";
import { evaluate, validatePolicy, toPolicy, TABLE_ARN } from "../lib/iam/policy.ts";

let failures = 0;
const bad = (m) => { failures++; console.log("  ✗ " + m); };
const good = (m) => console.log("  ✓ " + m);
const expect = (name, got, want) => (got === want ? good(name) : bad(`${name}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`));

for (const [quest, { problemCode, solutionCode }] of Object.entries(iamExercises)) {
  console.log(quest);
  const s = checkIamQuest(quest, problemCode);
  s.success ? bad("starter passes (should fail)") : good(`starter fails: ${s.message.slice(0, 100)}`);
  const a = checkIamQuest(quest, solutionCode);
  a.success ? good(`solution passes: ${a.message.slice(0, 100)}`) : bad(`solution fails: ${a.message}`);
}

// ── the evaluator ─────────────────────────────────────────────────────────
console.log("policy evaluator");
const doc = (statements) => ({ Version: "2012-10-17", Statement: statements });
const identity = (statements, name = "identity") => toPolicy(doc(statements), "identity", name);
const req = (action, resource = TABLE_ARN, context = {}, principal) => ({ action, resource, context, principal });

expect("implicit deny with no policies", evaluate(req("dynamodb:GetItem"), []).decision, "implicitDeny");
expect("allow", evaluate(req("dynamodb:GetItem"), [identity([{ Effect: "Allow", Action: "dynamodb:GetItem", Resource: TABLE_ARN }])]).decision, "allow");
expect("action matching is case-insensitive", evaluate(req("dynamodb:getitem"), [identity([{ Effect: "Allow", Action: "DynamoDB:GetItem", Resource: TABLE_ARN }])]).decision, "allow");
expect("wildcard action", evaluate(req("dynamodb:GetItem"), [identity([{ Effect: "Allow", Action: "dynamodb:Get*", Resource: "*" }])]).decision, "allow");
expect("wildcard does not cross services", evaluate(req("s3:GetObject"), [identity([{ Effect: "Allow", Action: "dynamodb:*", Resource: "*" }])]).decision, "implicitDeny");
expect("explicit deny wins", evaluate(req("dynamodb:GetItem"), [identity([{ Effect: "Allow", Action: "dynamodb:*", Resource: "*" }, { Effect: "Deny", Action: "dynamodb:GetItem", Resource: TABLE_ARN }])]).decision, "explicitDeny");
expect("NotAction", evaluate(req("dynamodb:DeleteTable"), [identity([{ Effect: "Allow", NotAction: "dynamodb:Delete*", Resource: "*" }])]).decision, "implicitDeny");
expect("resource wildcard", evaluate(req("dynamodb:Query", TABLE_ARN + "/index/by-type"), [identity([{ Effect: "Allow", Action: "dynamodb:Query", Resource: TABLE_ARN + "/index/*" }])]).decision, "allow");
expect("resource mismatch", evaluate(req("dynamodb:Query", TABLE_ARN + "/index/by-type"), [identity([{ Effect: "Allow", Action: "dynamodb:Query", Resource: TABLE_ARN }])]).decision, "implicitDeny");
expect("boundary caps", evaluate(req("dynamodb:GetItem"), [identity([{ Effect: "Allow", Action: "*", Resource: "*" }]), toPolicy(doc([{ Effect: "Allow", Action: "s3:*", Resource: "*" }]), "boundary")]).decision, "implicitDeny");
expect("boundary allows", evaluate(req("dynamodb:GetItem"), [identity([{ Effect: "Allow", Action: "*", Resource: "*" }]), toPolicy(doc([{ Effect: "Allow", Action: "dynamodb:*", Resource: "*" }]), "boundary")]).decision, "allow");
expect("boundary alone grants nothing", evaluate(req("dynamodb:GetItem"), [toPolicy(doc([{ Effect: "Allow", Action: "*", Resource: "*" }]), "boundary")]).decision, "implicitDeny");
expect("scp blocks", evaluate(req("dynamodb:GetItem"), [identity([{ Effect: "Allow", Action: "*", Resource: "*" }]), toPolicy(doc([{ Effect: "Allow", Action: "s3:*", Resource: "*" }]), "scp")]).decision, "implicitDeny");
expect("session policy narrows", evaluate(req("dynamodb:PutItem"), [identity([{ Effect: "Allow", Action: "dynamodb:*", Resource: "*" }]), toPolicy(doc([{ Effect: "Allow", Action: "dynamodb:GetItem", Resource: "*" }]), "session")]).decision, "implicitDeny");
expect("condition StringEquals", evaluate(req("dynamodb:GetItem", TABLE_ARN, { "aws:SourceVpc": "vpc-1" }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { StringEquals: { "aws:SourceVpc": "vpc-1" } } }])]).decision, "allow");
expect("condition missing key fails", evaluate(req("dynamodb:GetItem"), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { StringEquals: { "aws:SourceVpc": "vpc-1" } } }])]).decision, "implicitDeny");
expect("IfExists passes when missing", evaluate(req("dynamodb:GetItem"), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { StringEqualsIfExists: { "aws:SourceVpc": "vpc-1" } } }])]).decision, "allow");
expect("Bool SecureTransport deny", evaluate(req("s3:GetObject", "arn:aws:s3:::b/k", { "aws:SecureTransport": false }), [identity([{ Effect: "Allow", Action: "*", Resource: "*" }, { Effect: "Deny", Action: "*", Resource: "*", Condition: { Bool: { "aws:SecureTransport": "false" } } }])]).decision, "explicitDeny");
expect("IpAddress", evaluate(req("dynamodb:GetItem", TABLE_ARN, { "aws:SourceIp": "203.0.113.7" }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { IpAddress: { "aws:SourceIp": "203.0.113.0/24" } } }])]).decision, "allow");
expect("NotIpAddress", evaluate(req("dynamodb:GetItem", TABLE_ARN, { "aws:SourceIp": "198.51.100.9" }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { IpAddress: { "aws:SourceIp": "203.0.113.0/24" } } }])]).decision, "implicitDeny");
expect("ArnLike", evaluate(req("sqs:SendMessage", "arn:aws:sqs:ap-south-1:111122223333:q", { "aws:SourceArn": "arn:aws:s3:::alola-pokedex-media" }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { ArnLike: { "aws:SourceArn": "arn:aws:s3:::alola-*" } } }])]).decision, "allow");
expect("policy variable", evaluate(req("dynamodb:GetItem", TABLE_ARN, { "aws:username": "hau", "dynamodb:LeadingKeys": ["hau"] }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { "ForAllValues:StringEquals": { "dynamodb:LeadingKeys": ["${aws:username}"] } } }])]).decision, "allow");
expect("ForAllValues rejects a mixed set", evaluate(req("dynamodb:GetItem", TABLE_ARN, { "aws:username": "hau", "dynamodb:LeadingKeys": ["hau", "lillie"] }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { "ForAllValues:StringEquals": { "dynamodb:LeadingKeys": ["${aws:username}"] } } }])]).decision, "implicitDeny");
expect("ForAnyValue", evaluate(req("dynamodb:GetItem", TABLE_ARN, { "dynamodb:LeadingKeys": ["hau", "lillie"] }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { "ForAnyValue:StringEquals": { "dynamodb:LeadingKeys": ["lillie"] } } }])]).decision, "allow");
expect("single-valued operator with multivalued key is false", evaluate(req("dynamodb:GetItem", TABLE_ARN, { "dynamodb:LeadingKeys": ["hau", "lillie"] }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { StringEquals: { "dynamodb:LeadingKeys": "hau" } } }])]).decision, "implicitDeny");
expect("Null true when missing", evaluate(req("dynamodb:GetItem"), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { Null: { "aws:TokenIssueTime": "true" } } }])]).decision, "allow");
expect("tag equality variable", evaluate(req("dynamodb:GetItem", TABLE_ARN, { "aws:PrincipalTag/region": "galar", "aws:ResourceTag/region": "galar" }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { StringEquals: { "aws:ResourceTag/region": "${aws:PrincipalTag/region}" } } }])]).decision, "allow");
expect("tag mismatch", evaluate(req("dynamodb:GetItem", TABLE_ARN, { "aws:PrincipalTag/region": "alola", "aws:ResourceTag/region": "galar" }), [identity([{ Effect: "Allow", Action: "*", Resource: "*", Condition: { StringEquals: { "aws:ResourceTag/region": "${aws:PrincipalTag/region}" } } }])]).decision, "implicitDeny");

const trust = (statements) => toPolicy(doc(statements), "trust", "trust");
const role = "arn:aws:iam::111122223333:role/AetherResearchRole";
expect("trust: service principal", evaluate(req("sts:AssumeRole", role, {}, "lambda.amazonaws.com"), [trust([{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }])]).decision, "allow");
expect("trust: other service", evaluate(req("sts:AssumeRole", role, {}, "ec2.amazonaws.com"), [trust([{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }])]).decision, "implicitDeny");
expect("trust: account root covers roles in the account", evaluate(req("sts:AssumeRole", role, {}, "arn:aws:iam::444455556666:role/X"), [trust([{ Effect: "Allow", Principal: { AWS: "arn:aws:iam::444455556666:root" }, Action: "sts:AssumeRole" }])]).decision, "allow");
expect("trust: bare account id", evaluate(req("sts:AssumeRole", role, {}, "arn:aws:iam::444455556666:role/X"), [trust([{ Effect: "Allow", Principal: { AWS: "444455556666" }, Action: "sts:AssumeRole" }])]).decision, "allow");
expect("trust: wrong account", evaluate(req("sts:AssumeRole", role, {}, "arn:aws:iam::999988887777:role/X"), [trust([{ Effect: "Allow", Principal: { AWS: "arn:aws:iam::444455556666:root" }, Action: "sts:AssumeRole" }])]).decision, "implicitDeny");
expect("trust: role ARN matches its session", evaluate(req("sts:AssumeRole", role, {}, "arn:aws:sts::444455556666:assumed-role/X/session"), [trust([{ Effect: "Allow", Principal: { AWS: "arn:aws:iam::444455556666:role/X" }, Action: "sts:AssumeRole" }])]).decision, "allow");
expect("trust: external id", evaluate(req("sts:AssumeRole", role, { "sts:ExternalId": "nope" }, "arn:aws:iam::444455556666:role/X"), [trust([{ Effect: "Allow", Principal: { AWS: "444455556666" }, Action: "sts:AssumeRole", Condition: { StringEquals: { "sts:ExternalId": "yes" } } }])]).decision, "implicitDeny");

// ── validation ────────────────────────────────────────────────────────────
console.log("validation");
expect("missing version", validatePolicy({ Statement: [] }, "identity")?.includes("Version"), true);
expect("bad action", validatePolicy(doc([{ Effect: "Allow", Action: "GetItem", Resource: "*" }]), "identity")?.includes("vendor"), true);
expect("bad resource", validatePolicy(doc([{ Effect: "Allow", Action: "s3:*", Resource: "my-bucket" }]), "identity")?.includes("ARN format"), true);
expect("principal in identity policy", validatePolicy(doc([{ Effect: "Allow", Action: "s3:*", Resource: "*", Principal: "*" }]), "identity")?.includes("Principal"), true);
expect("trust without principal", validatePolicy(doc([{ Effect: "Allow", Action: "sts:AssumeRole" }]), "trust")?.includes("Principal"), true);
expect("trust with resource", validatePolicy(doc([{ Effect: "Allow", Action: "sts:AssumeRole", Principal: "*", Resource: "*" }]), "trust")?.includes("Resource"), true);
expect("bad operator", validatePolicy(doc([{ Effect: "Allow", Action: "s3:*", Resource: "*", Condition: { StringEqual: { "aws:username": "x" } } }]), "identity")?.includes("operator"), true);
expect("bad effect", validatePolicy(doc([{ Effect: "allow", Action: "s3:*", Resource: "*" }]), "identity")?.includes("Effect"), true);
expect("good policy", validatePolicy(doc([{ Sid: "A1", Effect: "Allow", Action: ["s3:GetObject"], Resource: "arn:aws:s3:::b/*", Condition: { "ForAllValues:StringEqualsIfExists": { "aws:TagKeys": ["a"] } } }]), "identity"), null);
expect("good trust", validatePolicy(doc([{ Effect: "Allow", Principal: { Federated: "arn:aws:iam::111122223333:oidc-provider/token.actions.githubusercontent.com" }, Action: "sts:AssumeRoleWithWebIdentity" }]), "trust"), null);

// ── lessons the checker must teach ─────────────────────────────────────────
console.log("checker lessons");
const sol = (q) => iamExercises[q].solutionCode;
const swap = (q, from, to) => { const s = sol(q); if (!s.includes(from)) throw new Error(`${q}: "${from}" not in solution`); return s.replace(from, to); };
const run = (q, code) => checkIamQuest(q, code);

expect("q1 no version is a lesson, not an API error", run("quest-1", swap("quest-1", 'Version: "2012-10-17",', "")).message.includes("2008-10-17"), true);
expect("q1 bad version", run("quest-1", swap("quest-1", '"2012-10-17"', '"2026-01-01"')).error, "MalformedPolicyDocument");
expect("q1 action without service", run("quest-1", swap("quest-1", '"dynamodb:GetItem"', '"GetItem"')).error, "MalformedPolicyDocument");
expect("q1 resource not ARN", run("quest-1", swap("quest-1", `"${TABLE_ARN}"`, '"alola-pokedex"')).error, "MalformedPolicyDocument");
expect("q1 resource * rejected", run("quest-1", swap("quest-1", `"${TABLE_ARN}"`, '"*"')).success, false);
expect("q1 policy document as object", run("quest-1", swap("quest-1", "JSON.stringify(policy)", "policy")).message.includes("JSON.stringify"), true);
expect("q1 single action string passes", run("quest-1", swap("quest-1", '["dynamodb:GetItem", "dynamodb:Query"]', '["dynamodb:GetItem", "dynamodb:Query", "dynamodb:BatchGetItem"]')).success, true);
expect("q1 only GetItem is too tight", run("quest-1", swap("quest-1", '["dynamodb:GetItem", "dynamodb:Query"]', '"dynamodb:GetItem"')).success, false);
expect("q1 wildcard table pattern rejected", run("quest-1", swap("quest-1", `"${TABLE_ARN}"`, '"arn:aws:dynamodb:*:*:table/*"')).success, false);
expect("q1 *Item rejected", run("quest-1", swap("quest-1", '"dynamodb:GetItem", "dynamodb:Query"', '"dynamodb:*Item", "dynamodb:Query"')).message.includes("write"), true);
expect("q2 extra action in trust policy", run("quest-2", swap("quest-2", 'Action: "sts:AssumeRole"', 'Action: ["sts:AssumeRole", "dynamodb:GetItem"]')).message.includes("does nothing"), true);

expect("q2 principal *", run("quest-2", swap("quest-2", '{ Service: "lambda.amazonaws.com" }', '"*"')).success, false);
expect("q2 AWS principal", run("quest-2", swap("quest-2", '{ Service: "lambda.amazonaws.com" }', '{ AWS: "arn:aws:iam::111122223333:root" }')).success, false);
expect("q2 wrong action", run("quest-2", swap("quest-2", '"sts:AssumeRole"', '"lambda:InvokeFunction"')).success, false);
expect("q2 wrong service", run("quest-2", swap("quest-2", "lambda.amazonaws.com", "ec2.amazonaws.com")).success, false);
expect("q2 resource in trust policy", run("quest-2", swap("quest-2", 'Action: "sts:AssumeRole",', 'Action: "sts:AssumeRole", Resource: "*",')).error, "MalformedPolicyDocument");
expect("q2 bad role name", run("quest-2", swap("quest-2", '"PokedexApiRole"', '"Pokedex API Role"')).error, "ValidationError");
expect("q2 array service passes", run("quest-2", swap("quest-2", '{ Service: "lambda.amazonaws.com" }', '{ Service: ["lambda.amazonaws.com"] }')).success, true);

expect("q3 dynamodb:* fails", run("quest-3", swap("quest-3", '["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"]', '"dynamodb:*"')).success, false);
expect("q3 resource * fails", run("quest-3", swap("quest-3", `"${TABLE_ARN}/index/*",`, '"*",')).success, false);
expect("q3 missing index too tight", run("quest-3", swap("quest-3", `"${TABLE_ARN}/index/*",`, "")).success, false);
expect("q3 Scan rejected", run("quest-3", swap("quest-3", '"dynamodb:Query"]', '"dynamodb:Query", "dynamodb:Scan"]')).success, false);
expect("q3 wrong role", run("quest-3", swap("quest-3", 'RoleName: "PokedexApiRole"', 'RoleName: "PokedexRole"')).error, "NoSuchEntity");
expect("q3 two statements pass", run("quest-3", swap("quest-3", 'Action: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"],', 'Action: ["dynamodb:GetItem", "dynamodb:PutItem"],').replace("  ],\n};", `    { Effect: "Allow", Action: "dynamodb:Query", Resource: ["${TABLE_ARN}", "${TABLE_ARN}/index/*"] },\n  ],\n};`)).success, true);

expect("q4 deny on bucket ARN only", run("quest-4", swap("quest-4", "Resource: `${bucketArn}/*`,\n    },\n  ],", "Resource: bucketArn,\n    },\n  ],")).message.includes("objects have their own ARNs"), true);
expect("q4 deny only DeleteObject", run("quest-4", swap("quest-4", '["s3:DeleteObject", "s3:DeleteObjectVersion"]', '"s3:DeleteObject"')).message.includes("DeleteObjectVersion"), true);
expect("q4 removing the allow is too tight", run("quest-4", swap("quest-4", 'Action: "s3:*"', 'Action: "s3:GetObject"')).success, false);
expect("q4 deny wildcard passes", run("quest-4", swap("quest-4", '["s3:DeleteObject", "s3:DeleteObjectVersion"]', '"s3:Delete*"')).success, true);
expect("q4 no deny but scoped allow is sent back to the concept", run("quest-4", swap("quest-4", 'Action: "s3:*"', 'Action: ["s3:GetObject", "s3:PutObject", "s3:ListBucket"]').replace(/\{\n\s+Sid: "NeverDelete"[\s\S]*?\},\n/, "")).message.includes("Add the Deny back"), true);

expect("q5 StringEquals without ForAllValues", run("quest-5", swap("quest-5", '"ForAllValues:StringEquals"', '"StringEquals"')).message.includes("ForAllValues"), true);
expect("q5 wrong variable", run("quest-5", swap("quest-5", "${cognito-identity.amazonaws.com:sub}", "${aws:username}")).success, false);
expect("q5 hard-coded id", run("quest-5", swap("quest-5", "${cognito-identity.amazonaws.com:sub}", "ap-south-1:0e7a1c1e-hau")).success, false);
expect("q5 Scan leaks", run("quest-5", swap("quest-5", '"dynamodb:UpdateItem"]', '"dynamodb:UpdateItem", "dynamodb:Scan"]')).message.includes("Scan"), true);
expect("q5 old version", run("quest-5", swap("quest-5", '"2012-10-17"', '"2008-10-17"')).error, "MalformedPolicyDocument");
expect("q5 ForAnyValue lets a mixed batch through", run("quest-5", swap("quest-5", '"ForAllValues:StringEquals"', '"ForAnyValue:StringEquals"')).message.includes("mixes"), true);
expect("q5 Null guard is accepted", run("quest-5", swap("quest-5", "Condition: {", 'Condition: {\n        Null: { "dynamodb:LeadingKeys": "false" },')).success, true);
expect("q5 wrong variable is diagnosed as wrong variable", run("quest-5", swap("quest-5", "${cognito-identity.amazonaws.com:sub}", "${aws:username}")).message.includes("not an IAM user name"), true);

expect("q6 AWS managed", run("quest-6", iamExercises["quest-6"].problemCode).message.includes("AWS managed"), true);
expect("q6 AdministratorAccess", run("quest-6", swap("quest-6", "arn:aws:iam::111122223333:policy/PokedexTableReadWrite", "arn:aws:iam::aws:policy/AdministratorAccess")).success, false);
expect("q6 wrong ARN", run("quest-6", swap("quest-6", "arn:aws:iam::111122223333:policy/PokedexTableReadWrite", "arn:aws:iam::111122223333:policy/PokedexTableAccess")).error, "NoSuchEntity");
expect("q6 ARN from response passes", run("quest-6", swap("quest-6", 'PolicyArn: "arn:aws:iam::111122223333:policy/PokedexTableReadWrite"', "PolicyArn: Policy.Arn")).success, true);
expect("q6 DeleteTable in shared policy", run("quest-6", swap("quest-6", '"dynamodb:BatchWriteItem"]', '"dynamodb:BatchWriteItem", "dynamodb:DeleteTable"]')).success, false);

expect("q7 principal *", run("quest-7", iamExercises["quest-7"].problemCode).success, false);
expect("q7 no external id", run("quest-7", swap("quest-7", 'Condition: {\n        StringEquals: { "sts:ExternalId": "aether-pokedex-2026" },\n      },', "")).message.includes("Confused deputy"), true);
expect("q7 wrong account", run("quest-7", swap("quest-7", "444455556666", "999988887777")).message.includes("isn't Aether"), true);
expect("q7 wrong account id → AccessDenied", run("quest-7", swap("quest-7", '"arn:aws:iam::444455556666:root"', '"arn:aws:iam::444455556666:user/ingest"')).error, "AccessDenied");
expect("q7 condition keys are case-insensitive", run("quest-7", swap("quest-7", '"sts:ExternalId"', '"sts:externalid"')).success, true);
expect("q7 wrong key", run("quest-7", swap("quest-7", '"sts:ExternalId"', '"aws:ExternalId"')).success, false);
expect("q7 wildcard external id", run("quest-7", swap("quest-7", 'StringEquals: { "sts:ExternalId": "aether-pokedex-2026" }', 'StringLike: { "sts:ExternalId": "aether-*" }')).message.includes("pattern"), true);
expect("q7 specific role principal passes", run("quest-7", swap("quest-7", '"arn:aws:iam::444455556666:root"', '"arn:aws:iam::444455556666:role/PokedexIngest"')).success, true);
expect("q7 bare account id passes", run("quest-7", swap("quest-7", '"arn:aws:iam::444455556666:root"', '"444455556666"')).success, true);
expect("q7 CreateRole variant passes", run("quest-7", swap("quest-7", "UpdateAssumeRolePolicyCommand({\n      RoleName: \"AetherResearchRole\",\n      PolicyDocument:", "CreateRoleCommand({\n      RoleName: \"AetherResearchRole\",\n      AssumeRolePolicyDocument:").replace("UpdateAssumeRolePolicyCommand }", "CreateRoleCommand }")).success, true);

expect("q8 duration too long", run("quest-8", iamExercises["quest-8"].problemCode).error, "ValidationError");
expect("q8 duration 7200 exceeds role max", run("quest-8", swap("quest-8", "DurationSeconds: 3600", "DurationSeconds: 7200")).message.includes("MaxSessionDuration"), true);
expect("q8 duration too short", run("quest-8", swap("quest-8", "DurationSeconds: 3600", "DurationSeconds: 600")).error, "ValidationError");
expect("q8 no session policy", run("quest-8", swap("quest-8", "Policy: JSON.stringify(readOnly),", "")).message.includes("session"), true);
expect("q8 session policy allows writes", run("quest-8", swap("quest-8", '["dynamodb:Scan", "dynamodb:Query"]', '"dynamodb:*"')).success, false);
expect("q8 bad session name", run("quest-8", swap("quest-8", '"nightly-audit"', '"nightly audit"')).error, "ValidationError");
expect("q8 15 minutes passes", run("quest-8", swap("quest-8", "DurationSeconds: 3600", "DurationSeconds: 900")).success, true);
expect("q8 omitted duration passes with a note", run("quest-8", swap("quest-8", "DurationSeconds: 3600,", "")).message.includes("default"), true);
expect("q8 deny-only session policy explained", run("quest-8", swap("quest-8", 'Effect: "Allow",\n      Action: ["dynamodb:Scan", "dynamodb:Query"]', 'Effect: "Deny",\n      Action: ["dynamodb:PutItem", "dynamodb:DeleteItem"]')).message.includes("only Deny"), true);

expect("q9 no sub condition", run("quest-9", iamExercises["quest-9"].problemCode).message.includes("Any GitHub repository"), true);
expect("q9 duplicate StringEquals key is caught", run("quest-9", swap("quest-9", "StringLike: {\n          \"token.actions.githubusercontent.com:sub\": \"repo:alola-pokedex/backend:ref:refs/heads/main\"", "StringEquals: {\n          \"token.actions.githubusercontent.com:sub\": \"repo:alola-pokedex/backend:*\"")).message.includes("silently replaces"), true);
expect("q9 StringEquals with wildcard", run("quest-9", swap("quest-9", '"token.actions.githubusercontent.com:aud": "sts.amazonaws.com",', '"token.actions.githubusercontent.com:aud": "sts.amazonaws.com", "token.actions.githubusercontent.com:sub": "repo:alola-pokedex/backend:*",').replace(/StringLike: \{[\s\S]*?\},\n/, "")).message.includes("StringLike"), true);
expect("q9 environment pin gets a specific message", run("quest-9", swap("quest-9", "ref:refs/heads/main", "environment:production")).message.includes("GitHub environment"), true);
expect("q9 sts:AssumeRole", run("quest-9", swap("quest-9", "sts:AssumeRoleWithWebIdentity", "sts:AssumeRole")).success, false);
expect("q9 no aud check", run("quest-9", swap("quest-9", 'StringEquals: {\n          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",\n        },', "")).message.includes("audience"), true);
expect("q9 wrong repo", run("quest-9", swap("quest-9", "repo:alola-pokedex/backend:ref:refs/heads/main", "repo:alola-pokedex/frontend:ref:refs/heads/main")).success, false);
expect("q9 repo wildcard passes with note", run("quest-9", swap("quest-9", "repo:alola-pokedex/backend:ref:refs/heads/main", "repo:alola-pokedex/backend:*")).data?.note?.includes("Pin"), true);
expect("q9 AWS principal", run("quest-9", swap("quest-9", "{ Federated: providerArn }", '{ AWS: "arn:aws:iam::111122223333:root" }')).success, false);

expect("q10 no condition", run("quest-10", iamExercises["quest-10"].problemCode).message.includes("escalation"), true);
expect("q10 keeps DeleteRolePermissionsBoundary", run("quest-10", swap("quest-10", '"iam:AttachRolePolicy"]', '"iam:AttachRolePolicy", "iam:DeleteRolePermissionsBoundary"]')).message.includes("DeleteRolePermissionsBoundary"), true);
expect("q10 wrong boundary", run("quest-10", swap("quest-10", "PokedexDeveloperBoundary", "PokedexBoundary")).success, false);
expect("q10 resource *", run("quest-10", swap("quest-10", 'Resource: teamRoles,\n      Condition', 'Resource: "*",\n      Condition')).success, false);
expect("q10 no PassRole", run("quest-10", swap("quest-10", 'Action: "iam:PassRole"', 'Action: "iam:GetRole"')).message.includes("PassRole"), true);
expect("q10 condition on PassRole explained", run("quest-10", swap("quest-10", 'Action: "iam:PassRole",\n      Resource: teamRoles,', 'Action: "iam:PassRole",\n      Resource: teamRoles,\n      Condition: { StringEquals: { "iam:PermissionsBoundary": boundaryArn } },')).message.includes("no boundary in its context"), true);
expect("q10 explicit deny of boundary removal passes", run("quest-10", sol("quest-10").replace("  ],\n};", `    { Effect: "Deny", Action: "iam:DeleteRolePermissionsBoundary", Resource: "*" },\n  ],\n};`)).success, true);
expect("boundary arn exported", BOUNDARY_ARN.endsWith("PokedexDeveloperBoundary"), true);

expect("q11 hard-coded", run("quest-11", iamExercises["quest-11"].problemCode).message.includes("hard-coded"), true);
expect("q11 wrong key", run("quest-11", swap("quest-11", "aws:ResourceTag/team", "aws:RequestTag/team")).success, false);
expect("q11 IfExists leaks untagged", run("quest-11", swap("quest-11", "StringEquals:", "StringEqualsIfExists:")).message.includes("untagged"), true);
expect("q11 old version", run("quest-11", swap("quest-11", '"2012-10-17"', '"2008-10-17"')).error, "MalformedPolicyDocument");

expect("syntax errors fail", run("quest-1", "const x = ;").success, false);
expect("unknown quest", run("quest-99", "x").success, false);
expect("q12 wrong analyzer type", run("quest-12", iamExercises["quest-12"].problemCode).message.includes("external-access"), true);
expect("q12 user before key → DeleteConflict", run("quest-12", swap("quest-12", '  await iam.send(new DeleteAccessKeyCommand({ UserName: "pokedex-api", AccessKeyId: "AKIAIOSFODNN7EXAMPLE" }));\n', "")).error, "DeleteConflict");
expect("q12 key only", run("quest-12", swap("quest-12", '  await iam.send(new DeleteUserCommand({ UserName: "pokedex-api" }));\n', "")).message.includes("user remains"), true);
expect("q12 bad age", run("quest-12", swap("quest-12", "unusedAccessAge: 90", "unusedAccessAge: 400")).error, "ValidationException");
expect("q12 no configuration defaults to 90", run("quest-12", swap("quest-12", "      configuration: { unusedAccess: { unusedAccessAge: 90 } },\n", "")).message.includes("90 days"), true);
expect("q12 org analyzer", run("quest-12", swap("quest-12", '"ACCOUNT_UNUSED_ACCESS"', '"ORGANIZATION_UNUSED_ACCESS"')).success, false);
const t0 = Date.now();
run("quest-1", "const x = " + "(".repeat(2000) + "1" + ")".repeat(2000) + ";");
run("quest-1", 'const policy = { Version: "2012-10-17", Statement: [' + '{ Effect: "Allow", Action: "*", Resource: "*" },'.repeat(3000) + "] };");
expect("pathological input is fast", Date.now() - t0 < 3000, true);

if (failures) {
  console.log(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log("\nLearn IAM unit checks OK");
