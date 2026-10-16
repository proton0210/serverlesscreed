import type { CourseConfig } from "@/lib/learn/types";
import { quests } from "./quests";

/** Each quest is hosted by one Data Critter (components/dynamodb/scene/critter-svg.tsx). */
const GUIDES: Record<string, string> = {
  "quest-1": "Rock",
  "quest-2": "Psychic",
  "quest-3": "Grass",
  "quest-4": "Electric",
  "quest-5": "Water",
  "quest-6": "Normal",
  "quest-7": "Flying",
  "quest-8": "Fire",
  "quest-9": "Electric",
  "quest-10": "Rock",
  "quest-11": "Grass",
  "quest-12": "Psychic",
};

export const IAM_REGIONS = {
  Alola: {
    part: "Part 1",
    title: "Foundations",
    blurb: "Policy documents and ARNs, roles and trust, least privilege, the evaluation logic, conditions and managed policies.",
    badge: "/iam/badges/alola-badge.svg",
    color: "var(--sc-alola)",
    ink: "#0b6b74",
  },
  Galar: {
    part: "Part 2",
    title: "Advanced patterns",
    blurb: "Cross-account trust, STS sessions, OIDC for CI, permissions boundaries and SCPs, ABAC — and a security review you could run on a real account.",
    badge: "/iam/badges/galar-badge.svg",
    color: "var(--sc-galar)",
    ink: "#9a3412",
  },
} as const;

export const iamCourse: CourseConfig = {
  id: "iam",
  name: "Learn IAM",
  service: "AWS IAM",
  basePath: "/iam",
  storageKey: "serverlesscreed:iam:progress:v1",
  certificates: { checkAnswerEndpoint: "/api/iam/check-answer" },
  regions: IAM_REGIONS,
  regionOrder: ["Alola", "Galar"],
  quests,
  guides: GUIDES,
  badgeId: (slug) => `iam-${slug}`,
  home: {
    headline: ["Guard the Pokédex.", "Master AWS IAM."],
    lede: "Every AccessDenied has a reason, and it's written in a policy. Learn to read and write them: a least-privilege role for a Lambda function, a trust policy for CI, a boundary for the whole team. Write real policy JSON and AWS SDK v3 code against a simulated IAM that evaluates each request in the order AWS does and answers with the real error codes. You've used the AWS console and met an AccessDenied; no IAM experience needed.",
    howItWorks: [
      { title: "Learn by evaluating", body: "Interactive explorers show how an allow, a deny and a boundary combine, and what a role session really contains, before you write a line." },
      { title: "Practice with real policies", body: "Write policy JSON and AWS SDK v3 code. Nothing runs: a simulated IAM parses it, evaluates test requests and answers with the real error codes." },
      { title: "Check and collect", body: "One question per quest. Get it right and the badge is yours." },
    ],
    whyOrder:
      "Every advanced IAM feature — cross-account trust, boundaries, SCPs, ABAC — is one more policy fed into the same evaluation logic. Alola makes that logic second nature first, so Galar can focus on production decisions.",
    whyGuide: "Rock",
    footer: "practice runs against a simulated IAM — no AWS account, no credentials, nothing is created. The simulator models the policy language and the services used in this course; other actions and condition keys may not be recognised.",
  },
};
