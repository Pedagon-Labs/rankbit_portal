import type { ReactNode } from "react";
import type { ReviewedQuestion } from "../../types";
import { useReviewedQuestion } from "../../hooks/data";

export function ReviewContent({
  id,
  children,
}: {
  id: string;
  children: (question: ReviewedQuestion) => ReactNode;
}) {
  const query = useReviewedQuestion(id);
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
  return <>{children(query.data)}</>;
}
