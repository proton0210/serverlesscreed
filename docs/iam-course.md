# Learn IAM (`/iam`)

12 quests (Alola 1–6, Galar 7–12) at `/iam`, on the shared learn engine (see `docs/s3-course.md`). Learners write AWS SDK v3 code against `@aws-sdk/client-iam` and `@aws-sdk/client-sts`; the interesting part of every exercise is the policy document inside the call.

| Piece | File |
| --- | --- |
| Quest list (Alola = Part 1, Galar = Part 2) | `lib/iam/quests.ts` |
| Course config, guides, home copy | `lib/iam/course.ts` |
| Lessons and quizzes | `lib/iam/content/part1.tsx`, `part2.tsx` (assembled by `lib/iam/quest-content.tsx`) |
| Practice tasks (plain strings) | `lib/iam/exercises.ts` |
| Policy language model | `lib/iam/policy.ts` — validation and the evaluation logic |
| Checker | `lib/iam/checker.ts` → `POST /api/iam/simulate-quest` |
| Editor + page | `components/iam/iam-code-editor.tsx`, `components/iam/iam-quest-page.tsx` |
| Interactive visuals | `components/iam/decision-explorer.tsx` (Quest 4), `components/iam/session-timeline.tsx` (Quest 8) |
| Routes | `app/iam/layout.tsx`, `app/iam/page.tsx`, `app/iam/[quest]/page.tsx` |
| Badges | `public/iam/badges/alola-badge.svg`, `galar-badge.svg` (original artwork) |

## How practice code is checked

Nothing submitted is executed. acorn parses the code; the literal arguments of `new XCommand({...})` are evaluated (object literals, `const` references, template strings, `JSON.stringify`, spreads), so the checker sees the policy document the learner built. `policy.ts` then does two things:

- **Validation** (`validatePolicy`) rejects what IAM rejects — missing actions, actions without a service prefix, resources that aren't ARNs, a `Principal` in an identity policy or a `Resource` in a trust policy, unknown condition operators — with a `MalformedPolicyDocument` error and a message close to IAM's own.
- **Evaluation** (`evaluate`) runs a request `{ action, resource, principal, context }` through the AWS enforcement order: explicit deny → SCP → resource/trust policy → identity policy → permissions boundary → session policy. It supports `Action`/`NotAction`, `Resource`/`NotResource`, `Principal` (AWS accounts and ARNs, services, federated providers), wildcards, policy variables (`${aws:PrincipalTag/region}`, `${cognito-identity.amazonaws.com:sub}`), the string/ARN/bool/numeric/date/IP/Null operators, `ForAllValues`/`ForAnyValue` and `IfExists`. Condition key names are case-insensitive, like IAM.

Each quest's rule in `checker.ts` probes the learner's policy with requests that must be allowed and requests that must be denied, and turns the first mismatch into a hint that names the concept (the confused deputy, the object ARN, the missing set operator). Real error codes are returned where one exists: `MalformedPolicyDocument`, `ValidationError` (STS durations, names), `NoSuchEntity`, `AccessDenied`.

The decision explorer in Quest 4 runs the same `evaluate` in the browser, so the lesson and the checker can never disagree.

## Keeping it current

Limits quoted in the lessons (20 managed policies per role, 6,144 / 10,240 characters, 1–12 hour sessions, 1 hour for role chaining, 2,048-character trust policies) were checked against the IAM User Guide's quotas page in October 2026. Review them, and the Quest 12 tooling (Access Analyzer, Identity Center, account access manager, centralised root access), when AWS changes them.

## Tests

- `npm run test:iam:unit` — every starter fails and every solution passes; the evaluator's rules; the lesson each checker must teach; pathological input stays fast.
- `npm run test:iam` — contract test against a running server (pages, API, certificates, course isolation).

Quiz answers live in `lib/certificates/quiz-answers.ts` (`IAM_QUIZ_ANSWERS`) and are graded by `/api/iam/check-answer`.
