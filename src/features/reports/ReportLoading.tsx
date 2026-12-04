import "../../styles/study.css";
import "./report.css";

export function isReportPath(pathname: string) {
  return /^\/reports\/[^/]+\/?$/.test(pathname);
}

export function ReportQuestionSkeleton() {
  return <div className="report-question-skeleton" role="status" aria-label="Loading question details">
    <div aria-hidden="true">
      <span className="report-placeholder report-placeholder-caption" />
      <span className="report-placeholder" />
      <span className="report-placeholder report-placeholder-short" />
      <div className="report-placeholder-answers">
        {[0, 1, 2, 3].map(index => <span key={index} className="report-placeholder" />)}
      </div>
    </div>
  </div>;
}

export function ReportSkeleton() {
  return <div className="study-layout assessment-report report-skeleton" role="status" aria-label="Loading assessment report">
    <div className="report-skeleton-header" aria-hidden="true">
      <div>
        <span className="report-placeholder report-placeholder-caption" />
        <span className="report-placeholder report-placeholder-title" />
        <span className="report-placeholder report-placeholder-short" />
      </div>
      <span className="report-placeholder report-placeholder-action" />
    </div>
    <div className="panel report-summary" aria-hidden="true">
      <div className="report-summary-metrics">
        {[0, 1, 2, 3].map(index => <div key={index}>
          <span className="report-placeholder report-placeholder-caption" />
          <span className="report-placeholder report-placeholder-metric" />
        </div>)}
      </div>
      <span className="report-placeholder report-placeholder-track" />
      <span className="report-placeholder report-placeholder-short" />
    </div>
    <div className="report-view-controls" aria-hidden="true"><span className="report-placeholder report-placeholder-tabs" /></div>
    <div className="panel report-workspace" aria-hidden="true">
      <span className="report-placeholder report-placeholder-caption" />
      <div className="report-review-grid">
        <div className="report-review-palette">
          <span className="report-placeholder report-placeholder-caption" />
          <div className="report-question-grid">
            {Array.from({ length: 16 }, (_, index) => <span key={index} className="report-placeholder report-placeholder-cell" />)}
          </div>
        </div>
        <ReportQuestionSkeleton />
      </div>
    </div>
  </div>;
}

export function PortalLoading({ label, pathname = window.location.pathname }: {
  label: string; pathname?: string;
}) {
  if (!isReportPath(pathname)) return <p className="loading" role="status">{label}</p>;
  return <div className="shell">
    <aside className="sidebar report-skeleton-sidebar" aria-hidden="true">
      <span className="report-placeholder report-placeholder-action" />
      {Array.from({ length: 7 }, (_, index) => <span key={index} className="report-placeholder report-placeholder-short" />)}
    </aside>
    <div className="shell-main">
      <div className="topbar" aria-hidden="true"><span className="report-placeholder report-placeholder-caption" /></div>
      <main className="page"><ReportSkeleton /></main>
    </div>
  </div>;
}
