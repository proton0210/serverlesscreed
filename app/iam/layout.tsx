import type { Metadata } from "next";
import { CourseShell } from "@/components/learn/course-shell";

export const metadata: Metadata = {
  metadataBase: new URL("https://serverlesscreed.com"),
  title: "Learn AWS IAM — Free Interactive Tutorials",
  description:
    "Learn AWS IAM through 12 Pokémon-themed quests: policy documents, roles and trust, least privilege, evaluation logic, conditions, cross-account access, STS, OIDC, permissions boundaries and ABAC. No signup, AWS account or credentials needed.",
  alternates: { canonical: "/iam" },
};

export default function IamLayout({ children }: { children: React.ReactNode }) {
  return <CourseShell courseId="iam">{children}</CourseShell>;
}
