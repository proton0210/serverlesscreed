import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IamQuestPage } from "@/components/iam/iam-quest-page";
import { availableQuests, getQuestMeta } from "@/lib/iam/quests";
import { iamQuestContent } from "@/lib/iam/quest-content";
import { iamExercises } from "@/lib/iam/exercises";

type Params = { params: Promise<{ quest: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return availableQuests.map((q) => ({ quest: q.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { quest } = await params;
  const meta = getQuestMeta(quest);
  if (!meta) return {};
  const canonical = `/iam/${meta.slug}`;
  return {
    title: `${meta.title} — AWS IAM`,
    description: meta.subtitle,
    keywords: ["AWS IAM", "IAM tutorial", "IAM policy examples", "IAM policies", "trust policy", "AssumeRole", "permission boundary", "AWS SDK v3", ...meta.topics],
    alternates: { canonical },
    openGraph: { type: "article", title: `${meta.title} — Learn AWS IAM · ServerlessCreed`, description: meta.subtitle, url: canonical },
    twitter: { card: "summary_large_image", title: `${meta.title} — Learn AWS IAM · ServerlessCreed`, description: meta.subtitle },
  };
}

export default async function IamQuest({ params }: Params) {
  const { quest } = await params;
  const meta = getQuestMeta(quest);
  const content = iamQuestContent[quest];
  if (!meta || !content) notFound();
  return <IamQuestPage meta={meta} content={content} exercise={iamExercises[quest]} />;
}
