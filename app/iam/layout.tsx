import type { Metadata } from "next";
import { CourseShell } from "@/components/learn/course-shell";

export const metadata: Metadata = {
  metadataBase: new URL("https://serverlesscreed.com"),
  title: "Learn AWS IAM — Free Interactive Tutorials",
  description:
    "Free hands-on AWS IAM tutorial. Write real IAM policies, trust policies and least-privilege roles; learn cross-account access, OIDC, boundaries and ABAC. No AWS account needed.",
  alternates: { canonical: "/iam" },
};

export default function IamLayout({ children }: { children: React.ReactNode }) {
  return <CourseShell courseId="iam">{children}</CourseShell>;
}
