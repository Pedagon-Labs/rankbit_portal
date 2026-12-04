import { useId } from "react";
import { Pie, PieChart, Cell, Tooltip } from "recharts";
import { duration } from "../../components/ui";
import type { Outcome, Result } from "../../types";
import { summarize } from "../assessment/engine";

export const outcomeLabels = {
  correct: "Correct", incorrect: "Incorrect", unattempted: "Skipped",
  pending: "Ungraded", dropped: "Bonus",
} satisfies Record<Outcome, string>;
export const outcomeSymbols = { correct: "✓", incorrect: "×", unattempted: "–", pending: "?", dropped: "+" };
export const outcomes = Object.keys(outcomeLabels) as Outcome[];

export function OutcomeLegend() {
  return <ul className="study-legend">{outcomes.map(outcome => (
    <li key={outcome}><span className={"study-outcome " + outcome} aria-hidden="true">{outcomeSymbols[outcome]}</span>{outcomeLabels[outcome]}</li>
  ))}</ul>;
}

export function PerformanceChart({ name, rows, select, active, overall = false }: {
  name: string; rows: Result["rows"]; select: (outcome: Outcome) => void; active?: string; overall?: boolean;
}) {
  const title = useId();
  const counts = outcomes.map(outcome => ({
    outcome, name: outcomeLabels[outcome], value: rows.filter(row => row.outcome === outcome).length,
  }));
  const slices = counts.filter(item => item.value);
  const detail = slices.find(item => item.outcome === active);
  const stats = summarize(rows);
  const format = (value: number) => value + " (" + Math.round(100 * value / (rows.length || 1)) + "%)";
  return (
    <article className="panel report-chart" aria-labelledby={title}>
      <h3 id={title}>{name}</h3>
      <div className="report-doughnut">
        {slices.length > 0 && (
          <PieChart width={116} height={116} accessibilityLayer={false}>
            <Pie data={slices} dataKey="value" innerRadius={40} outerRadius={55}
              isAnimationActive={false} stroke="var(--card)"
              onClick={slice => select(slice.outcome)}>
              {slices.map(slice => <Cell key={slice.outcome} fill={"var(--study-" + slice.outcome + ")"} />)}
            </Pie>
            <Tooltip formatter={value => format(Number(value))}
              contentStyle={{ background: "var(--card)", borderColor: "var(--line)" }}
              itemStyle={{ color: "var(--text)" }} />
          </PieChart>
        )}
        <div className="report-doughnut-total"><strong>{rows.length}</strong><small>questions</small></div>
      </div>
      {rows.length ? <div className="report-chart-counts" role="group" aria-label={name + " outcome filters"}>
        {slices.map(slice => <button className={"study-outcome " + slice.outcome} key={slice.outcome}
          type="button" title={slice.name + " " + format(slice.value)}
          aria-label={slice.name + " " + format(slice.value)}
          aria-pressed={detail?.outcome === slice.outcome}
          onClick={() => select(slice.outcome)}>
          {outcomeSymbols[slice.outcome]} {slice.value}
        </button>)}
      </div> : <small>No questions in this attempt.</small>}
      {detail && <small aria-live="polite">{detail.name} {format(detail.value)}</small>}
      {!overall && rows.length > 0 && <p className="report-subject-detail">
        {stats.marks} marks · {stats.graded ? stats.accuracy + "% accuracy" : "No graded responses"}<br />
        {stats.attempted} attempted · {duration(stats.ms)}
      </p>}
    </article>
  );
}
