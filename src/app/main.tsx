import React, { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/instrument-sans";
import "../styles/app.css";
import { PortalLoading } from "../features/reports/ReportLoading";

class Boundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="loading">
        <h1>Unable to load the workspace</h1>
        <button className="button primary" onClick={() => location.reload()}>
          Reload
        </button>
      </main>
    ) : (
      this.props.children
    );
  }
}
const MockPortal =
  import.meta.env.VITE_API_BASE_URL || import.meta.env.DEV || import.meta.env.MODE === "mock"
    ? lazy(() => import("./MockPortal"))
    : undefined;
createRoot(document.getElementById("root")!).render(
  <Boundary>
    <Suspense
      fallback={
        <PortalLoading label="Loading workspace…" />
      }
    >
      {MockPortal ? (
        <MockPortal />
      ) : (
        <main className="loading">
          <h1>Rankbit student portal</h1>
          <p>
            The student workspace will be available after the production
            services are connected.
          </p>
        </main>
      )}
    </Suspense>
  </Boundary>,
);
