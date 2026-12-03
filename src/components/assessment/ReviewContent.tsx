import type { ReactNode } from "react";
import type { ReviewedQuestion } from "../../types";
import { useQuestion, useReviewedQuestion } from "../../hooks/data";

export function ReviewContent({
  id,
  attempt,
  contentOnly = false,
  children,
}: {
  id: string;
  attempt?: string;
  contentOnly?: boolean;
  children: (question: ReviewedQuestion) => ReactNode;
}) {
  const review = useReviewedQuestion(id,!contentOnly,attempt);
  const prompt = useQuestion(id,contentOnly);
  const query = contentOnly ? prompt : review;
  if (query.isError)
    return (
      <p role="alert">
        Could not load question details.{" "}
        <button className="text-button" onClick={() => void query.refetch()}>
          Retry
        </button>
      </p>
    );
  if (!query.data) return <p role="status">Loading question details…</p>;
  return <>{children(contentOnly ? {...query.data,answer:""} : review.data!)}</>;
}
