import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Empty,
  Head,
  duration,
  dateLabel,
  PanelTitle,
} from "../../components/ui";
import { useProfile } from "../../stores/portal";
import {
  chapterOf,
  rangeMatch,
  rowsOf,
  subjectOf,
  useChapters,
} from "../../hooks/data";
import { groupPerformance, summarize } from "../assessment/engine";
import { Heatmap } from "../dashboard/Overview";
import { PerformanceTable } from "../reports/Report";
export default function Analytics() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data: chapters = [] } = useChapters();
  const attempts = useProfile()!.attempts.filter(
    (a) => a.finished && rangeMatch(a.finished, from, to),
  );
  const rows = rowsOf(attempts);
  const stats = summarize(rows);
  const series = [...attempts]
    .sort((a, b) => a.finished! - b.finished!)
    .map((a) => {
      const s = summarize(a.result!.rows);
      return {
        date: dateLabel(a.finished!),
        accuracy: s.graded ? s.accuracy : null,
        score: a.result!.maximum
          ? Math.round((100 * a.result!.marks) / a.result!.maximum)
          : null,
        questions: s.attempted,
      };
    });
  return (
    <>
      <Head
        label="INSIGHTS"
        title="Performance analytics"
        description="Explore trends from your submitted assessments."
      />
      <div className="filters">
        <label>
          From
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
      </div>
      {!attempts.length ? (
        <Empty>
          Submit an assessment or adjust the date range to see your performance.
        </Empty>
      ) : (
        <>
          <div className="grid stats">
            {[
              ["Questions attempted", stats.attempted],
              ["Accuracy", stats.graded ? stats.accuracy + "%" : "—"],
              [
                "Average time per question",
                duration(rows.length ? stats.ms / rows.length : 0),
              ],
              ["Completed", attempts.length],
            ].map(([label, value]) => (
              <div className="panel stat" key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <div className="grid three">
            {(
              [
                [
                  "accuracy",
                  "Accuracy over time",
                  "Correct ÷ graded answers (%)",
                ],
                ["score", "Score trend", "Marks ÷ maximum (%)"],
                [
                  "questions",
                  "Questions attempted",
                  "Questions answered per assessment",
                ],
              ] as const
            ).map(([key, title, method]) => (
              <section className="panel" key={key}>
                <PanelTitle title={title} />
                <p className="muted">{method}</p>
                {series.length < 2 ? (
                  <p>
                    {series[0][key] ?? "—"}
                    {key !== "questions" && series[0][key] !== null
                      ? "%"
                      : ""}{" "}
                    · One assessment
                  </p>
                ) : (
                  <div className="chart-wrap">
                    <ResponsiveContainer width="100%" height={170}>
                      <LineChart
                        data={series}
                        accessibilityLayer
                        margin={{ left: -24, right: 15 }}
                      >
                        <CartesianGrid stroke="var(--line)" vertical={false} />
                        <XAxis dataKey="date" hide />
                        <YAxis tick={{ fill: "var(--muted)", fontSize: 12 }} />
                        <Tooltip
                          contentStyle={{
                            background: "var(--card)",
                            color: "var(--text)",
                            border: "1px solid var(--line)",
                          }}
                        />
                        <Line
                          type="linear"
                          dataKey={key}
                          stroke="var(--amber)"
                          strokeWidth={2}
                          isAnimationActive={false}
                          dot
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </section>
            ))}
          </div>
          <section className="panel">
            <PanelTitle title="Subject performance" />
            <PerformanceTable groups={groupPerformance(rows, subjectOf)} />
          </section>
          <section className="panel">
            <PanelTitle title="Chapter performance" />
            <PerformanceTable
              groups={groupPerformance(
                rows,
                (id) => chapters.find((c) => c.id === chapterOf(id))?.name,
              )}
              chapter
            />
          </section>
          <div className="grid two">
            <section className="panel">
              <PanelTitle title="Practice consistency" />
              <Heatmap
                attempts={attempts}
                end={to ? new Date(to + "T12:00:00").getTime() : Date.now()}
              />
            </section>
            <section className="panel">
              <PanelTitle title="Answer distribution" />
              {[
                ["Correct", stats.correct],
                ["Incorrect", stats.incorrect],
                ["Unattempted", stats.unattempted],
              ].map(([label, value]) => (
                <div className="time-row" key={label}>
                  <span>
                    {label} · {value}
                  </span>
                  <progress
                    aria-label={String(label)}
                    max={rows.length || 1}
                    value={Number(value)}
                  />
                </div>
              ))}
            </section>
          </div>
        </>
      )}
    </>
  );
}
