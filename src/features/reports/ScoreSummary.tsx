import { duration } from "../../components/ui";
import type { Outcome, Result } from "../../types";
import { summarize } from "../assessment/engine";

export const outcomeLabels = {
  correct: "Correct",
  incorrect: "Incorrect",
  unattempted: "Skipped",
  pending: "Ungraded",
  dropped: "Bonus",
} satisfies Record<Outcome, string>;

export const outcomeSymbols = { correct: "✓", incorrect: "×", unattempted: "–", pending: "?", dropped: "+" };
export const outcomes = Object.keys(outcomeLabels) as Outcome[];

export function ScoreSummary({ result, active, select }: {
  result: Result; active: string; select: (outcome: Outcome | "") => void;
}) {
  const { rows, marks, maximum } = result;
  const stats = summarize(rows);
  const counts = outcomes.map(outcome => ({
    outcome,
    count: rows.filter(row => row.outcome === outcome).length,
  }));
  const bonus = rows.filter(row => row.outcome === "dropped").reduce((sum, row) => sum + row.marks, 0);
  return <section className="panel report-summary" aria-label="Performance overview">
    <dl className="report-summary-metrics">
      <div><dt>Score</dt><dd>{marks} <small>/ {maximum}</small></dd></div>
      <div><dt>Accuracy</dt><dd>{stats.graded ? stats.accuracy + "%" : "—"}</dd></div>
      <div><dt>Attempted</dt><dd>{stats.attempted} <small>/ {rows.length}</small></dd></div>
      <div><dt>Time spent</dt><dd>{duration(stats.ms)}</dd></div>
    </dl>
    {rows.length > 0 && <>
      <div className="report-outcome-track" aria-hidden="true">
        {counts.filter(item => item.count > 0).map(({ outcome, count }) =>
          <span key={outcome} style={{ flexGrow: count, background: "var(--study-" + outcome + ")" }} />)}
      </div>
      <div className="report-outcome-controls" role="group" aria-label="Filter by answer outcome">
        {counts.filter(item => item.count > 0 || item.outcome === "correct" || item.outcome === "incorrect" || item.outcome === "unattempted")
          .map(({ outcome, count }) =>
            <button key={outcome} type="button" aria-pressed={active === outcome} disabled={!count}
              onClick={() => select(active === outcome ? "" : outcome)}>
              <span className={"study-outcome " + outcome} aria-hidden="true">{outcomeSymbols[outcome]}</span>
              {outcomeLabels[outcome]} <strong>{count}</strong>
            </button>)}
      </div>
    </>}
    {(bonus !== 0 || stats.pending > 0) && <p className="report-summary-note">
      {bonus !== 0 && <span>{bonus} bonus marks. </span>}
      {stats.pending > 0 && <span>{stats.pending} ungraded questions excluded from scoring.</span>}
    </p>}
  </section>;
}
