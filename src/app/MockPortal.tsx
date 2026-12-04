import { lazy, Suspense, useEffect } from "react";

import {
  createBrowserRouter,
  createRoutesFromElements,
  Navigate,
  Outlet,
  Route,
  RouterProvider,
  useLocation,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { restoreProfile, retrySaves, submitExpired, usePortal, useProfile } from "../stores/portal";
import { apiNow, usingApi } from "../services/api";
import { useCatalogue } from "../hooks/data";
import { PortalLoading, ReportSkeleton } from "../features/reports/ReportLoading";

const Shell = lazy(() => import("../components/layout/Shell"));
const Auth = lazy(() => usingApi
  ? import("../features/authentication/ClerkAuth")
  : import("../features/authentication/Auth"));
const ClerkSession = lazy(() => import("../features/authentication/ClerkSession"));
const Overview = lazy(() => import("../features/dashboard/Overview"));
const Papers = lazy(() => import("../features/papers/Papers"));
const Practice = lazy(() => import("../features/practice/Practice"));
const Exam = lazy(() => import("../features/assessment/Exam"));
const Report = lazy(() => import("../features/reports/Report"));
const Revision = lazy(() => import("../features/revision/Revision"));
const Analytics = lazy(() => import("../features/analytics/Analytics"));
const History = lazy(() => import("../features/reports/History"));
const Account = lazy(() => import("../features/settings/Account"));
const Onboarding = lazy(() => import("../features/authentication/Onboarding"));
const client = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, retry: false } },
});
usePortal.subscribe((state, previous) => {
  if (state.active === previous.active) return;
  for (const queryKey of [["assessment-question"], ["question"], ["review"], ["report-question"], ["practice-question"]])
    client.removeQueries({ queryKey });
});
function Protected() {
  const active = usePortal((s) => s.active);
  const pending = useProfile()?.onboardingRequired;
  const loc = useLocation();
  const catalogue = useCatalogue(!!active && !pending);
  if (pending) return <Navigate to="/onboarding" replace />;
  if (active && catalogue.isPending)
    return <PortalLoading label="Loading paper catalogue…" pathname={loc.pathname} />;
  if (active && catalogue.isError)
    return (
      <main className="loading">
        <h1>Unable to load the paper catalogue</h1>
        <p>Check that the local data directory is available.</p>
        <button
          className="button primary"
          onClick={() => void catalogue.refetch()}
        >
          Retry
        </button>
      </main>
    );
  return active ? (
    <Outlet />
  ) : (
    <Navigate to="/login" state={{ from: loc.pathname + loc.search + loc.hash }} replace />
  );
}
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route
      element={
        <Suspense
          fallback={
            <PortalLoading label="Loading workspace…" />
          }
        >
          <Outlet />
        </Suspense>
      }
    >
      <Route path="/login/*" element={<Auth key="login" />} />
      <Route path="/signup/*" element={<Auth key="signup" />} />
      <Route path="/forgot-password/*" element={<Auth key="forgot" />} />
      {usingApi && <Route path="/link-account" element={<Auth key="link" />} />}
      {usingApi && <Route path="/onboarding" element={<Onboarding />} />}
      <Route element={<Protected />}>
        <Route path="/assessment/:id" element={<Exam />} />
        <Route element={<Shell />}>
          <Route index element={<Overview />} />
          <Route path="/papers/:id?" element={<Papers />} />
          <Route path="/practice" element={<Practice key="practice" />} />
          <Route path="/custom" element={<Practice key="custom" custom />} />
          <Route path="/history" element={<History />} />
          <Route path="/reports/:id" element={<Suspense fallback={<ReportSkeleton />}><Report /></Suspense>} />
          <Route
            path="/bookmarks"
            element={<Revision key="bookmarks" kind="bookmarks" />}
          />
          <Route
            path="/mistakes"
            element={<Revision key="mistakes" kind="mistakes" />}
          />
          <Route
            path="/weak-chapters"
            element={<Revision key="weak" kind="weak" />}
          />
          <Route path="/analytics" element={<Analytics />} />
          <Route
            path="/subscription"
            element={<Account key="subscription" page="subscription" />}
          />
          <Route
            path="/settings"
            element={<Account key="settings" page="settings" />}
          />
          <Route
            path="/support"
            element={<Account key="support" page="support" />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Route>,
  ),
);
function App() {
  const theme = usePortal((s) => s.theme);
  const restoring = usePortal((s) => s.restoring);
  const issue = usePortal((s) => s.issue);
  useEffect(() => {
    const reconnect = () => {
      if (usingApi && !usePortal.getState().active)
        void restoreProfile().catch(() => undefined);
      else retrySaves();
    };
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, []);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme]);
  useEffect(() => {
    const sweep = () => {
      const { active, profiles } = usePortal.getState();
      if (!active) return;
      const now = apiNow();
      for (const a of profiles[active]?.attempts ?? [])
        if (!a.finished && typeof a.deadline === "number" && a.deadline <= now)
          submitExpired(a.id, now);
    };
    sweep();
    const timer = window.setInterval(sweep, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <>
      {import.meta.env.PROD && !usingApi && <div className="hosted-preview">Demo preview · Sample papers and simulated accounts. Progress stays in this browser.</div>}
      {issue && <div className="hosted-preview" role="alert">{issue}{" "}
        {usingApi && <button className="text-button" onClick={() => {
          if(usePortal.getState().active)retrySaves(); else void restoreProfile().catch(()=>undefined);
        }}>Retry connection</button>}
        {" "}<button className="text-button" onClick={()=>usePortal.setState({issue:undefined})}>Dismiss</button>
      </div>}
      {restoring ? <PortalLoading label="Connecting to Rankbit…" /> : <RouterProvider router={router} />}
    </>
  );
}
export default function MockPortal() {
  return (
    <QueryClientProvider client={client}>
      {usingApi ? (
        <Suspense fallback={<PortalLoading label="Connecting to Rankbit…" />}>
          <ClerkSession><App /></ClerkSession>
        </Suspense>
      ) : <App />}
    </QueryClientProvider>
  );
}
