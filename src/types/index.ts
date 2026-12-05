export const subjects = ["Physics", "Chemistry", "Mathematics"] as const;
export type Subject = (typeof subjects)[number];
export type Kind = "mcq" | "numerical";
export type QuestionAsset = {
  url: string;
  alt: string;
  type: "diagram" | "equation";
  inline?: boolean;
};
export type Chapter = {
  id: string;
  name: string;
  subject: Subject;
  syllabus?: "current" | "removed";
};
export type MarkingScheme = Record<
  Kind,
  { correct: number; incorrect: number }
> & {
  numerical: {
    correct: number;
    incorrect: number;
    integer?: boolean;
    tolerance?: number;
  };
};
export type Question = {
  id: string;
  subject: Subject;
  chapter?: string;
  year: number;
  kind: Kind;
  html: string;
  options?: string[];
  optionLabels?: string[];
  multiple?: boolean;
  gradingPending?: boolean;
  gradingMode?: string;
  answerVerification?: "official" | "source";
  bonusMarks?: number;
  syllabus?: "source-removed" | "unverified";
  marking?: {
    correct: number;
    incorrect: number;
    integer?: boolean;
    tolerance?: number;
  };
  assets?: QuestionAsset[];
};
export type ReviewedQuestion = Question & {
  answer: string;
  explanation?: string;
  explanationHtml?: string;
  acceptedAnswers?: string[];
};
export type Paper = {
  id: string;
  date: string;
  session: number;
  shift: number;
  minutes: number;
  questionIds: string[];
  pendingCount?: number;
  marking: MarkingScheme;
};
export type Configuration = {
  title: string;
  source: "paper" | "chapter" | "custom";
  sourceId?: string;
  mode: "exam" | "practice";
  ids: string[];
  minutes?: number;
  marking: MarkingScheme;
};
export type Response = {
  value?: string;
  visited: boolean;
  review?: boolean;
  checked?: string;
  ms: number;
};
export type Attempt = {
  id: string;
  config: Configuration;
  started: number;
  deadline?: number;
  finished?: number;
  index: number;
  entered: number;
  paused?: boolean;
  workspaceVisit?: string | null;
  responses: Record<string, Response>;
  result?: Result;
};
export type Outcome = "correct" | "incorrect" | "unattempted" | "pending" | "dropped";
export type Result = {
  marks: number;
  maximum: number;
  rows: {
    id: string;
    outcome: Outcome;
    marks: number;
    ms: number;
    answered?: boolean;
    answerVerification?: Question["answerVerification"];
    acceptedAnswersUsed?: string[];
  }[];
};
export type User = {
  id: string;
  name: string;
  email: string;
  target: string;
  practiceTimer?: boolean;
};
export type Subscription = {
  plan: "trial" | "session" | "seasonal" | "institution";
  expiry?: number;
  payment?: "pending" | "success" | "failed";
};
