## What this changes

<!-- One or two sentences. Link the issue: "Closes #123". -->

## Type

- [ ] Lesson fix (wording, accuracy, outdated AWS behaviour)
- [ ] Checker fix (correct answer rejected or wrong answer accepted)
- [ ] New quest
- [ ] Scene or interactive visual
- [ ] Engine, UI or tooling

## Accuracy

<!-- For any lesson or checker change: which AWS documentation pages did you check? -->

-

## Checklist

- [ ] `npm run lint` and `npx tsc --noEmit` pass
- [ ] `npm run test:dynamodb:sdk`, `npm run test:cdk:unit` and `npm run test:iam:unit` pass
- [ ] Contract tests pass for the course I changed (`test:dynamodb` / `test:s3` / `test:cdk` / `test:iam`), one fresh server per suite
- [ ] Every starter still fails and every reference solution still passes
- [ ] New quests: quiz answer added to `lib/certificates/quiz-answers.ts`, not revealed in the lesson, and the correct option isn't the longest one
- [ ] New quests: the title carries the AWS term and the exercise goal describes the outcome, not the line to type
- [ ] No real AWS account IDs, ARNs, endpoints or credentials (examples use `111122223333`)
- [ ] No official Pokémon artwork, sprites or models
- [ ] Commits are signed off (`git commit -s`)

## Screenshots

<!-- For any visible change: before and after. -->
