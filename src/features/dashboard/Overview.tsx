import { Link, useLocation } from "react-router-dom";
import {
  Activity,
  BookOpen,
  Clock3,
  FileCheck2,
  Files,
  Target,
  ArrowUpRight,
  Zap,
} from "lucide-react";
import { Head, Go, PanelTitle, duration, Empty } from "../../components/ui";
import { useProfile } from "../../stores/portal";
import {
  rowsOf,
  localDay,
  chapterOf,
  subjectOf,
  useChapters,
} from "../../hooks/data";
import { subjects, type Attempt } from "../../types";
import { summarize } from "../assessment/engine";
import { subjectIcons } from "../practice/Practice";
import { AttemptList } from "../reports/History";
import { accessLabel, useNow } from "../subscriptions/access";
export function Heatmap({
  attempts,
  end = Date.now(),
}: {
  attempts: Attempt[];
  end?: number;
}) {
  const daily = new Map<string, number>();
  for (const a of attempts) {
    if (a.finished && a.result) {
      const day = localDay(a.finished);
      daily.set(
        day,
        (daily.get(day) ?? 0) + summarize(a.result.rows).attempted,
      );
    }
  }
  const today = new Date(end);
  const cells = Array.from({ length: 84 }, (_, i) => {
    const date = new Date(today);
    date.setDate(date.getDate() - 83 + i);
    const day = localDay(+date);
    return { day, total: daily.get(day) ?? 0 };
  });
  return (
    <div className="heat-wrap">
      <div className="heat-labels">
        <span>12 weeks ago</span>
        <span>Today</span>
      </div>
      <div
        className="heatmap"
        role="img"
        aria-label={
          cells.filter((c) => c.total).length +
          " active days in the last 12 weeks"
        }
      >
        {cells.map(({ day, total }) => (
          <span
            key={day}
            title={day + " · " + total + " questions"}
            className={"heat-" + Math.min(4, Math.ceil(total / 3))}
          />
        ))}
      </div>
      <div className="heat-key">
        <span>Fewer</span>
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} className={"heat-" + i} />
        ))}
        <span>More</span>
      </div>
    </div>
  );
}
export default function Overview() {
  const profile = useProfile()!;
  const now = useNow();
  const { state } = useLocation();
  const { data: chapters = [] } = useChapters();
  const attempts = profile.attempts;
  const rows = rowsOf(attempts);
  const all = summarize(rows);
  const recent = attempts.find((a) => !a.finished && typeof a.deadline !== "number");
  const stats = [
    ["Questions attempted", all.attempted, Target],
    ["Overall accuracy", all.graded ? all.accuracy + "%" : "—", Activity],
    ["Tests completed", attempts.filter((a) => a.finished).length, FileCheck2],
    [
      "Practice time",
      duration(
        rowsOf(attempts.filter((a) => a.config.mode === "practice")).reduce(
          (s, r) => s + r.ms,
          0,
        ),
      ),
      Clock3,
    ],
  ] as const;
  return (
    <>
      <Head
        label="YOUR STUDY WORKSPACE"
        title={"Welcome, " + profile.user.name.split(" ")[0] + "."}
        description="Choose your next session and pick up where you left off."
        action={
          <span className="target">
            <Target size={16} /> JEE Main · {profile.user.target}
          </span>
        }
      />
      {state?.trialStarted && profile.subscription?.plan === "trial" &&
        (profile.subscription.expiry ?? 0) > now && (
          <div className="trial-line" role="status">
            <Zap size={16} />
            <div><strong>Your 24-hour free trial is active.</strong>
              <p>Explore previous-year papers, chapter-wise practice and custom assessments.</p>
            </div>
          </div>
        )}
      <section className="hero">
        <div>
          <div className="eyebrow">
            <Zap size={15} /> NEXT STUDY SESSION
          </div>
          <h2>
            {recent
              ? "Pick up where you left off."
              : "Ready for your next paper?"}
          </h2>
          <p>
            {recent
              ? recent.config.title
              : "Choose a previous-year paper to practise under exam conditions."}
          </p>
          <div className="row wrap">
            <Go to={recent ? "/assessment/" + recent.id : "/papers"}>
              {recent ? "Resume assessment" : "Browse papers"}{" "}
              <ArrowUpRight size={15} />
            </Go>
            <Go to="/practice" secondary>
              Chapter practice
            </Go>
          </div>
        </div>
        <div className="hero-mark" aria-hidden="true">
          <Files size={86} strokeWidth={1} />
        </div>
      </section>
      {!profile.subscription && (
        <div className="trial-line">
          <Zap size={16} />
          <span>
            Activate your free 24-hour trial when you’re ready to start.
          </span>
          <Link to="/subscription">Activate trial</Link>
        </div>
      )}
      {profile.subscription && (
        <div className="trial-line">
          <Zap size={16} /> {accessLabel(profile.subscription, now)}{" "}
          <Link to="/subscription">Manage access</Link>
        </div>
      )}
      <div className="grid stats">
        {stats.map(([label, value, Icon]) => (
          <div className="panel stat" key={label}>
            <div>
              <Icon size={16} />
              <span>{label}</span>
            </div>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="overview-split">
        <section className="panel">
          <PanelTitle
            title="Subject performance"
            to="/analytics"
            label="View analytics"
          />
          <div className="subject-list">
            {subjects.map((subject, i) => {
              const Icon = subjectIcons[i];
              const items = rows.filter((r) => subjectOf(r.id) === subject);
              const s = summarize(items);
              const chapterIds = [
                ...new Set(items.map((r) => chapterOf(r.id)).filter(Boolean)),
              ];
              const weakest = chapterIds
                .map((id) => ({
                  id,
                  ...summarize(items.filter((r) => chapterOf(r.id) === id)),
                }))
                .filter((r) => r.graded >= 5 && r.accuracy < 60)
                .sort((a, b) => a.accuracy - b.accuracy)[0];
              return (
                <Link
                  className="subject-row"
                  key={subject}
                  to={"/practice?subject=" + subject}
                >
                  <span className="subject-icon">
                    <Icon size={19} />
                  </span>
                  <span>
                    <strong>{subject}</strong>
                    <small>
                      {s.attempted} attempted · {chapterIds.length} chapters
                      {weakest
                        ? " · Revisit " +
                          chapters.find((c) => c.id === weakest.id)?.name
                        : ""}
                    </small>
                  </span>
                  <span className="subject-accuracy">
                    {s.graded ? s.accuracy + "%" : "—"}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
        <section className="panel">
          <PanelTitle title="Study consistency" />
          <p className="muted">Questions answered over the last 12 weeks</p>
          <Heatmap attempts={attempts} />
          {!all.attempted && (
            <p className="muted">
              Your activity appears after you submit a session.
            </p>
          )}
        </section>
      </div>
      <section className="panel">
        <PanelTitle
          title="Recent assessments"
          to="/history"
          label="Test history"
        />
        {attempts.length ? (
          <AttemptList list={attempts.slice(0, 4)} compact />
        ) : (
          <Empty>Completed and in-progress assessments will appear here.</Empty>
        )}
      </section>
    </>
  );
}
