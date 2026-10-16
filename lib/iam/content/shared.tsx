import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import type { QuestContent } from "@/lib/learn/types";

/** Section heading with an icon. */
export const h = (Icon: IconType, label: string): ReactNode => (
  <span className="inline-flex items-center gap-2">
    <Icon aria-hidden className="h-5 w-5" />
    <span>{label}</span>
  </span>
);

type Snippet = NonNullable<QuestContent["sections"][number]["codeSnippets"]>[number];

export const js = (label: string, code: string): Snippet => ({ language: "javascript", label, code });
export const json = (label: string, code: string): Snippet => ({ language: "json", label, code });
export const yaml = (label: string, code: string): Snippet => ({ language: "yaml", label, code });

export const client = `import { IAMClient } from "@aws-sdk/client-iam";

// IAM is a global service: the Region only picks the endpoint.
const client = new IAMClient({ region: "ap-south-1" });`;

export const ACCOUNT = "111122223333";
export const TABLE = "arn:aws:dynamodb:ap-south-1:111122223333:table/alola-pokedex";
export const BUCKET = "arn:aws:s3:::alola-pokedex-media";

export type RawContent = Record<string, QuestContent>;
