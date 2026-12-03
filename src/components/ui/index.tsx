import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import logoSvg from "../../../logo.svg?raw";

export function Brand() {
  return (
    <span className="brand" role="img" aria-label="Rankbit" dangerouslySetInnerHTML={{ __html: logoSvg }} />
  );
}
export function Head({
  label,
  title,
  description,
  action,
}: {
  label?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        {label && <div className="eyebrow">{label}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </header>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Go({
  to,
  children,
  secondary = false,
}: {
  to: string;
  children: ReactNode;
  secondary?: boolean;
}) {
  return (
    <Link to={to} className={"button " + (secondary ? "secondary" : "primary")}>
      {children}
    </Link>
  );
}
export function PanelTitle({
  title,
  to,
  label,
}: {
  title: string;
  to?: string;
  label?: string;
}) {
  return (
    <div className="panel-title">
      <h2>{title}</h2>
      {to && (
        <Link to={to}>
          {label ?? "View all"} <ArrowUpRight size={13} />
        </Link>
      )}
    </div>
  );
}
export const dateLabel = (value: string | number) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(typeof value === "string" ? { timeZone: "UTC" } : {}),
  }).format(new Date(value));
export const duration = (ms: number) =>
  ms < 60000 ? Math.floor(ms / 1000) + "s" : Math.floor(ms / 60000) + " min";
