import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  LayoutGrid,
  Files,
  BookOpen,
  SlidersHorizontal,
  History,
  Bookmark,
  NotebookPen,
  Target,
  ChartNoAxesCombined,
  CreditCard,
  Settings,
  CircleHelp,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  Sun,
  Moon,
  Bell,
  ChevronDown,
  Search,
  X,
} from "lucide-react";
import { Brand } from "../ui";
import { usePortal, useProfile } from "../../stores/portal";
import { AccessBadge } from "../../features/subscriptions/access";
const sections = [
  {
    label: "STUDY",
    items: [
      ["/", "Overview", LayoutGrid],
      ["/papers", "Previous-year papers", Files],
      ["/practice", "Chapter-wise practice", BookOpen],
      ["/custom", "Custom tests", SlidersHorizontal],
      ["/history", "Test history", History],
    ],
  },
  {
    label: "REVISION",
    items: [
      ["/bookmarks", "Bookmarks", Bookmark],
      ["/mistakes", "Mistake notebook", NotebookPen],
      ["/weak-chapters", "Weak chapters", Target],
    ],
  },
  {
    label: "INSIGHTS",
    items: [["/analytics", "Performance analytics", ChartNoAxesCombined]],
  },
  {
    label: "ACCOUNT",
    items: [
      ["/subscription", "My subscription", CreditCard],
      ["/settings", "Settings", Settings],
      ["/support", "Help and support", CircleHelp],
    ],
  },
] as const;
const links = sections.flatMap((s) => [...s.items]);
export default function Shell() {
  const profile = useProfile()!;
  const theme = usePortal((s) => s.theme);
  const setTheme = usePortal((s) => s.setTheme);
  const logout = usePortal((s) => s.logout);
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [popover, setPopover] = useState("");
  const [search, setSearch] = useState("");
  const { pathname } = useLocation();
  const current =
    links.find(([to]) => to === pathname)?.[1] ??
    (pathname.startsWith("/reports")
      ? "Assessment report"
      : pathname.startsWith("/papers")
        ? "Previous-year papers"
        : "Student portal");
  const toggle = (value: string) =>
    setPopover((p) => (p === value ? "" : value));
  return (
    <div
      className={
        "shell " +
        (collapsed ? "collapsed " : "") +
        (drawer ? "drawer-open" : "")
      }
    >
      {drawer && (
        <button
          className="drawer-scrim"
          aria-label="Close navigation"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside className="sidebar">
        <div className="side-brand">
          <NavLink
            to="/"
            onClick={() => setDrawer(false)}
            aria-label="Rankbit overview"
          >
            <Brand />
          </NavLink>
          <button
            className="icon-button desktop-toggle"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
          </button>
          <button
            className="icon-button mobile-toggle"
            onClick={() => setDrawer(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Main navigation">
          {sections.map((section) => (
            <div className="nav-section" key={section.label}>
              <div className="nav-label">{section.label}</div>
              {section.items.map(([to, label, Icon]) => (
                <NavLink
                  key={to}
                  to={to}
                  title={label}
                  end={to === "/"}
                  onClick={() => {
                    setDrawer(false);
                    setPopover("");
                  }}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-bottom">
          <AccessBadge />
        </div>
      </aside>
      <div className="shell-main">
        <header className="topbar">
          <button
            className="icon-button mobile-toggle"
            aria-label="Open navigation"
            onClick={() => setDrawer(true)}
          >
            <Menu size={20} />
          </button>
          <span className="breadcrumb">{current}</span>
          <div className="toolbar">
            <button
              className="icon-button"
              aria-label="Search navigation"
              aria-expanded={popover === "search"}
              onClick={() => toggle("search")}
            >
              <Search size={18} />
            </button>
            <button
              className="icon-button"
              aria-label="Toggle theme"
              onClick={() =>
                setTheme(
                  document.documentElement.dataset.theme === "dark"
                    ? "light"
                    : "dark",
                )
              }
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button
              className="icon-button"
              aria-label="Notifications"
              aria-expanded={popover === "notifications"}
              onClick={() => toggle("notifications")}
            >
              <Bell size={18} />
            </button>
            <button
              className="profile-button"
              aria-label="Profile menu"
              aria-expanded={popover === "profile"}
              onClick={() => toggle("profile")}
            >
              <span className="avatar">
                {profile.user.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="profile-name">
                {profile.user.name.split(" ")[0]}
              </span>
              <ChevronDown size={14} />
            </button>
            {popover && (
              <div
                className="popover"
                onKeyDown={(e) => {
                  if (e.key === "Escape") setPopover("");
                }}
              >
                {popover === "notifications" && (
                  <>
                    <strong>Notifications</strong>
                    <p>You’re all caught up.</p>
                  </>
                )}
                {popover === "profile" && (
                  <>
                    <strong>{profile.user.name}</strong>
                    <p>{profile.user.email}</p>
                    <NavLink to="/settings" onClick={() => setPopover("")}>
                      Settings
                    </NavLink>
                    <button className="button secondary" onClick={logout}>
                      Log out
                    </button>
                  </>
                )}
                {popover === "search" && (
                  <>
                    <input
                      autoFocus
                      aria-label="Find a page"
                      placeholder="Find a page"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    {links
                      .filter(([, name]) =>
                        name.toLowerCase().includes(search.toLowerCase()),
                      )
                      .map(([to, name]) => (
                        <NavLink
                          to={to}
                          key={to}
                          onClick={() => setPopover("")}
                        >
                          {name}
                        </NavLink>
                      ))}
                  </>
                )}
              </div>
            )}
          </div>
        </header>
        <main className="page">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
