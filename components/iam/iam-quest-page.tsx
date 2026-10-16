"use client";

import type { QuestContent, QuestMeta } from "@/lib/learn/types";
import type { IamExercise } from "@/lib/iam/exercises";
import { LessonPage } from "@/components/learn/lesson/lesson-page";
import { IamCodeEditor } from "./iam-code-editor";
import { InlineCode } from "./inline-code";

/** An IAM quest: lesson, optional policy challenge checked by /api/iam/simulate-quest, and the check. */
export function IamQuestPage({ meta, content, exercise }: { meta: QuestMeta; content: QuestContent; exercise?: IamExercise }) {
  return (
    <LessonPage
      meta={meta}
      content={content}
      challenge={
        exercise && {
          brief: (
            <p>
              <InlineCode text={exercise.brief} />
            </p>
          ),
          render: (onSuccess) => (
            <IamCodeEditor
              questId={meta.slug}
              problemCode={exercise.problemCode}
              solutionCode={exercise.solutionCode}
              goal={<InlineCode text={exercise.goal} />}
              onSuccess={onSuccess}
            />
          ),
        }
      }
    />
  );
}
