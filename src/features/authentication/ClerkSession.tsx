import { ClerkProvider, useClerk, useSession } from "@clerk/react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { setApiSession } from "../../services/api";
import { resetClerkProfile, restoreProfile } from "../../stores/portal";
import { PortalLoading } from "../reports/ReportLoading";

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

export const clerkAppearance = {
  variables: {
    colorPrimary: "#e9b64c",
    colorPrimaryForeground: "#181818",
    colorBackground: "#222222",
    colorForeground: "#f5f3ee",
    colorMutedForeground: "#a5a39d",
    colorInput: "#181818",
    colorInputForeground: "#f5f3ee",
    colorNeutral: "#f5f3ee",
    fontFamily: '"Instrument Sans Variable", "Instrument Sans", sans-serif',
    borderRadius: "0.55rem",
  },
};

function SessionBridge({ children }: { children: ReactNode }) {
  const { isLoaded, session } = useSession();
  const { signOut } = useClerk();
  const id = session?.id ?? "";
  const current = useRef({ session, signOut });
  useLayoutEffect(() => { current.current = { session, signOut }; }, [session, signOut]);
  const [ready, setReady] = useState<string>();
  useLayoutEffect(() => {
    if (!isLoaded) return;
    setApiSession(id ? {
      getToken: async () => current.current.session?.id === id
        ? current.current.session.getToken() : null,
      signOut: () => current.current.signOut({ sessionId: id, redirectUrl: "/login" }),
    } : undefined);
    resetClerkProfile(Boolean(id));
    setReady(id);
    if (id) void restoreProfile().catch(() => undefined);
    return () => setApiSession(undefined);
  }, [isLoaded, id]);
  if (!isLoaded || ready !== id)
    return <PortalLoading label="Connecting to Rankbit…" />;
  return children;
}

export default function ClerkSession({ children }: { children: ReactNode }) {
  if (!publishableKey)
    return <p className="loading" role="alert">Rankbit sign-in is not configured.</p>;
  return (
    <ClerkProvider
      publishableKey={publishableKey}
      appearance={clerkAppearance}
      signInUrl="/login"
      signUpUrl="/signup"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
      afterSignOutUrl="/login"
      allowedRedirectOrigins={[window.location.origin]}
    >
      <SessionBridge>{children}</SessionBridge>
    </ClerkProvider>
  );
}

export function ManageClerkAccount() {
  const { openUserProfile } = useClerk();
  return <button className="button secondary" onClick={() => openUserProfile()}>Manage sign-in and sessions</button>;
}
