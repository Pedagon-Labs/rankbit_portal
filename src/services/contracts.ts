import type {
  Attempt,
  Chapter,
  Configuration,
  Paper,
  Question,
  Response,
  Result,
  ReviewedQuestion,
  Subscription,
  User,
} from "../types";
export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "";
export const endpoints = {
  auth: "/api/auth",
  users: "/api/users",
  papers: "/api/papers",
  chapters: "/api/chapters",
  questions: "/api/questions",
  assessments: "/api/assessments",
  attempts: "/api/attempts",
  reports: "/api/reports",
  bookmarks: "/api/bookmarks",
  analytics: "/api/analytics",
  subscriptions: "/api/subscriptions",
  payments: "/api/payments",
} as const;
export interface CatalogueService {
  listPapers(): Promise<Paper[]>;
  listChapters(): Promise<Chapter[]>;
  listQuestions(): Promise<Question[]>;
}

export interface AuthService {
  signIn(email: string, password: string): Promise<User>;
  signUp(name: string, email: string, password: string): Promise<User>;
  reset(email: string): Promise<void>;
}

export interface AccountService {
  current(): Promise<User | undefined>;
  update(user: User): Promise<User>;
}

export interface AssessmentService {
  start(config: Configuration): Promise<Attempt>;
  load(id: string): Promise<Attempt>;
  list(): Promise<Attempt[]>;
  saveResponse(
    attemptId: string,
    questionId: string,
    value: Pick<Response, "value" | "review">,
  ): Promise<Attempt>;
  submit(id: string): Promise<Attempt>;
}

export interface StudyService {
  report(
    attemptId: string,
  ): Promise<{ result: Result; questions: ReviewedQuestion[] }>;
  bookmarks(): Promise<string[]>;
  setBookmark(questionId: string, saved: boolean): Promise<void>;
  analytics(range: {
    from?: string;
    to?: string;
  }): Promise<Pick<Attempt, "id" | "started" | "finished" | "result">[]>;
}

export interface BillingService {
  subscription(): Promise<Subscription | undefined>;
  activateTrial(): Promise<Subscription>;
  beginPayment(
    plan: "session" | "seasonal",
  ): Promise<{ checkoutUrl: string; paymentId: string }>;
}
