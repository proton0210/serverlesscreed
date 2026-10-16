// Learn IAM contract test. Run against a server: TEST_ORIGIN=http://localhost:3100 npm run test:iam
// Needs Node 22.18+ (imports the TypeScript exercise file directly).
import assert from "node:assert/strict";
import { iamExercises } from "../lib/iam/exercises.ts";
import { IAM_QUIZ_ANSWERS } from "../lib/certificates/quiz-answers.ts";

const origin = process.env.TEST_ORIGIN || "http://localhost:3100";
const slugs = Array.from({ length: 12 }, (_, i) => `quest-${i + 1}`);

for (const path of ["", ...slugs.map((s) => "/" + s)]) {
  const res = await fetch(origin + "/iam" + path, { redirect: "manual" });
  assert.equal(res.status, 200, "status " + path);
  const html = await res.text();
  assert.ok(html.includes("https://serverlesscreed.com/iam" + path), "canonical missing: " + path);
  assert.ok(!/href="\/(dynamodb|s3|cdk)\/quest/.test(html), "links into another course: " + path);
  if (path) {
    assert.ok(html.includes("Quick Quiz"), "quiz missing: " + path);
    const slug = path.slice(1);
    assert.equal(html.includes('id="practice"'), Boolean(iamExercises[slug]), "practice section mismatch: " + path);
  }
}
assert.equal((await fetch(origin + "/iam/quest-13")).status, 404, "unknown quest should 404");

async function check(questId, code, status = 200) {
  const res = await fetch(origin + "/api/iam/simulate-quest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ questId, code }),
  });
  assert.equal(res.status, status, questId);
  return res.json();
}

const ids = Object.keys(iamExercises);
assert.equal(ids.length, 12, "exercises for quests 1–12");
for (const id of ids) {
  const { problemCode, solutionCode } = iamExercises[id];
  const starter = await check(id, problemCode);
  assert.equal(starter.success, false, `${id}: starter code should fail`);
  const solution = await check(id, solutionCode);
  assert.equal(solution.success, true, `${id}: solution should pass — ${solution.message}`);
}

// Specific lessons the checker must teach (the unit test covers the rest).
const q = (id, from, to) => iamExercises[id].solutionCode.replace(from, to);
assert.equal((await check("quest-1", q("quest-1", '"dynamodb:GetItem"', '"GetItem"'))).error, "MalformedPolicyDocument");
assert.match((await check("quest-4", iamExercises["quest-4"].problemCode)).message, /own ARNs/);
assert.match((await check("quest-5", q("quest-5", '"ForAllValues:StringEquals"', '"StringEquals"'))).message, /ForAllValues/);
assert.match((await check("quest-7", q("quest-7", 'Condition: {\n        StringEquals: { "sts:ExternalId": "aether-pokedex-2026" },\n      },', ""))).message, /Confused deputy/);
assert.equal((await check("quest-8", q("quest-8", "DurationSeconds: 3600", "DurationSeconds: 7200"))).error, "ValidationError");
assert.match((await check("quest-9", iamExercises["quest-9"].problemCode)).message, /Any GitHub repository/);
assert.match((await check("quest-10", iamExercises["quest-10"].problemCode)).message, /escalation/);
assert.equal((await check("quest-2", "const x = ;")).success, false, "syntax errors fail");
await check("quest-2", "", 400);
await check("quest-2", "x".repeat(20001), 413);

// Answers never ship in the page: checks are graded by /api/iam/check-answer.
const q4html = await (await fetch(origin + "/iam/quest-4")).text();
assert.ok(!/answerIndex/.test(q4html), "quiz answer shipped in the page");

// Certificates: stamps from passing IAM routes, then claim the three IAM tiers.
const learnerId = crypto.randomUUID();
async function answer(quest, option, status = 200) {
  const res = await fetch(origin + "/api/iam/check-answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quest, option, learnerId }) });
  assert.equal(res.status, status, "check-answer " + quest);
  return res.json();
}
const wrong = await answer("quest-1", (IAM_QUIZ_ANSWERS["quest-1"] + 1) % 4);
assert.equal(wrong.correct, false);
assert.equal(wrong.stamp, undefined, "no stamp for a wrong answer");
await answer("quest-99", 0, 400);
const stamps = [];
for (const [quest, option] of Object.entries(IAM_QUIZ_ANSWERS)) {
  const r = await answer(quest, option);
  assert.equal(r.correct, true, quest + " check");
  assert.ok(r.stamp, quest + " check stamp");
  stamps.push(r.stamp);
}
const failing = await fetch(origin + "/api/iam/simulate-quest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questId: "quest-1", code: iamExercises["quest-1"].problemCode, learnerId }) });
assert.equal((await failing.json()).stamp, undefined, "no stamp for a failing run");
for (const id of ids) {
  const res = await fetch(origin + "/api/iam/simulate-quest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questId: id, code: iamExercises[id].solutionCode, learnerId }) });
  const r = await res.json();
  assert.ok(r.stamp, id + " code stamp");
  stamps.push(r.stamp);
}
async function cert(body, status) {
  const res = await fetch(origin + "/api/certificates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.equal(res.status, status, JSON.stringify(body).slice(0, 80));
  return res.json();
}
// IAM stamps never count toward other courses' certificates: quest ids are prefixed "iam:".
assert.ok((await cert({ tier: "s3-foundations", name: "Test Learner", learnerId, stamps }, 400)).missing.length > 0, "IAM stamps must not unlock S3");
const partial = stamps.filter((t) => !JSON.parse(Buffer.from(t.split(".")[0], "base64url")).q.endsWith("quest-12"));
assert.deepEqual((await cert({ tier: "iam-advanced", name: "Test Learner", learnerId, stamps: partial }, 400)).missing, ["iam:quest-12:code", "iam:quest-12:check"]);
const issued = {};
for (const tier of ["iam-foundations", "iam-advanced", "iam-practitioner"]) {
  issued[tier] = await cert({ tier, name: "Test Learner", learnerId, stamps }, 201);
  assert.match(issued[tier].id, /^SC-/);
}
const page = await (await fetch(origin + "/c/" + issued["iam-practitioner"].id)).text();
assert.ok(page.includes("Identity and Access Practitioner") && page.includes("for AWS Identity and Access Management"), "IAM certificate page");
assert.ok(page.includes('href="/iam/quest-12"') && !page.includes('href="/s3/quest'), "certificate links to IAM quests");
assert.ok(!/Pok[eé]mon/.test(page.match(/<main[\s\S]*<\/main>/)?.[0] ?? ""), "no Pokémon names on the certificate page");
const og = await fetch(origin + "/c/" + issued["iam-foundations"].id + "/opengraph-image");
assert.equal(og.status, 200, "social image");
assert.equal(og.headers.get("content-type"), "image/png");
for (const { id, manageKey } of Object.values(issued)) {
  assert.equal((await fetch(origin + "/api/certificates/" + id, { method: "DELETE", headers: { "x-manage-key": manageKey } })).status, 200);
}

console.log(`Learn IAM: ${slugs.length + 1} pages, ${ids.length} exercises, and certificates (stamps, course isolation, 3 tiers, page, OG, delete) OK`);
