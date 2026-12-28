import { can } from "@operant/core";
import { Card, cn, EmptyState } from "@operant/ui";
import { Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { managesPeople } from "../../lib/nav.ts";
import { useViewer } from "../../lib/viewer.ts";

/** Pages for whoever looks after the team's records. Leave, profiles and one's own onboarding steps are for everyone. */
const HR_PAGES = ["/people", "/people/org-chart", "/people/structure"];

export function PeopleLayout() {
  const me = useViewer();
  const path = useRouterState({ select: (s) => s.location.pathname }).replace(/(.)\/$/, "$1");
  if (HR_PAGES.includes(path) && !managesPeople(me.org.permissions)) {
    if (path === "/people" && can(me.org.permissions, "leave", "read")) return <Navigate to="/people/leave" replace />;
    return (
      <div className="mx-auto max-w-xl p-8">
        <Card>
          <EmptyState icon={<Lock />} title="This page is for HR" description="Ask an admin to give you the HR role under Settings → Roles & access if you need it." />
        </Card>
      </div>
    );
  }
  return (
    <div>
      <Outlet />
    </div>
  );
}

export function PageBody({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8 sm:py-8", className)}>{children}</div>;
}
