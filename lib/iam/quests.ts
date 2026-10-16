import type { QuestMeta as SharedQuestMeta } from "@/lib/learn/types";

export type QuestMeta = SharedQuestMeta & { region: "Alola" | "Galar" };

const q = (m: Omit<QuestMeta, "accentColor" | "accentForegroundColor" | "status">): QuestMeta => ({
  accentColor: m.region === "Alola" ? "#0f8f9b" : "#c2410c",
  accentForegroundColor: "#FFFFFF",
  status: "available",
  ...m,
});

/** Learn IAM: the Alola Pokédex team decides who — and what — may touch its tables, buckets and functions. */
export const quests: QuestMeta[] = [
  q({
    slug: "quest-1",
    title: "Anatomy of a Policy",
    subtitle: "Write your first IAM policy document: Version, Statement, Effect, Action and a Resource ARN that actually points somewhere.",
    topics: ["Policy documents", "ARNs", "Actions"],
    region: "Alola",
    difficulty: "Beginner",
    duration: "12 min",
  }),
  q({
    slug: "quest-2",
    title: "Roles, Not Users",
    subtitle: "Give the Pokédex API a role with a trust policy instead of baking an access key into the function.",
    topics: ["IAM roles", "Trust policies", "sts:AssumeRole"],
    region: "Alola",
    difficulty: "Beginner",
    duration: "13 min",
  }),
  q({
    slug: "quest-3",
    title: "Least Privilege",
    subtitle: "Replace dynamodb:* on * with exactly the actions the function makes, on exactly the table it touches.",
    topics: ["Least privilege", "Wildcards", "Resource scoping"],
    region: "Alola",
    difficulty: "Beginner",
    duration: "14 min",
  }),
  q({
    slug: "quest-4",
    title: "How IAM Decides",
    subtitle: "Walk the evaluation logic — implicit deny, explicit allow, explicit deny wins — and fix a Deny that denies nothing.",
    topics: ["Evaluation logic", "Explicit deny", "S3 object ARNs"],
    region: "Alola",
    difficulty: "Intermediate",
    duration: "15 min",
  }),
  q({
    slug: "quest-5",
    title: "Conditions and Policy Variables",
    subtitle: "Give every trainer row-level access to their own items and nobody else's, with one policy, a policy variable and a dynamodb:LeadingKeys condition.",
    topics: ["Conditions", "Policy variables", "Fine-grained access"],
    region: "Alola",
    difficulty: "Intermediate",
    duration: "15 min",
  }),
  q({
    slug: "quest-6",
    title: "Managed vs Inline Policies",
    subtitle: "Turn a copy-pasted inline policy into one customer managed policy, and learn why AWS managed policies are a starting point, not an ending.",
    topics: ["Managed policies", "Inline policies", "Policy versions"],
    region: "Alola",
    difficulty: "Intermediate",
    duration: "13 min",
  }),
  q({
    slug: "quest-7",
    title: "Trust Across Accounts",
    subtitle: "Create a cross-account role the Aether Foundation's account may assume, and stop the confused deputy with an external ID.",
    topics: ["Cross-account roles", "sts:ExternalId", "Confused deputy"],
    region: "Galar",
    difficulty: "Intermediate",
    duration: "15 min",
  }),
  q({
    slug: "quest-8",
    title: "AssumeRole and Session Policies",
    subtitle: "Assume a role with STS, pick a session duration the role allows, and scope the session down with a session policy.",
    topics: ["AWS STS", "Session duration", "Session policies"],
    region: "Galar",
    difficulty: "Intermediate",
    duration: "14 min",
  }),
  q({
    slug: "quest-9",
    title: "No Keys in CI: OIDC for GitHub Actions",
    subtitle: "Deploy from GitHub Actions with OIDC federation, and pin the trust to one repository and one branch.",
    topics: ["OIDC federation", "AssumeRoleWithWebIdentity", "Trust conditions"],
    region: "Galar",
    difficulty: "Advanced",
    duration: "16 min",
  }),
  q({
    slug: "quest-10",
    title: "Permissions Boundaries and SCPs",
    subtitle: "Let developers create their own roles without creating administrators: permissions boundaries, SCPs and RCPs.",
    topics: ["Permissions boundaries", "SCPs and RCPs", "Privilege escalation"],
    region: "Galar",
    difficulty: "Advanced",
    duration: "16 min",
  }),
  q({
    slug: "quest-11",
    title: "ABAC: Let Tags Decide",
    subtitle: "One policy for every regional team with attribute-based access control: aws:ResourceTag meets aws:PrincipalTag.",
    topics: ["ABAC", "aws:ResourceTag", "aws:PrincipalTag"],
    region: "Galar",
    difficulty: "Advanced",
    duration: "14 min",
  }),
  q({
    slug: "quest-12",
    title: "Champion's Security Review",
    subtitle: "Review the finished account for humans, workloads, unused access, root hardening and monitoring before launch.",
    topics: ["IAM Access Analyzer", "Identity Center", "Root user"],
    region: "Galar",
    difficulty: "Advanced",
    duration: "16 min",
  }),
];

export const availableQuests = quests.filter((quest) => quest.status === "available");

export function getQuestMeta(slug: string): QuestMeta | undefined {
  return availableQuests.find((quest) => quest.slug === slug);
}
