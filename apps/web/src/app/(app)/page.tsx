import { can, grantedScope } from "@quercy/core";
import type { Metadata } from "next";

import { DashboardGrid } from "@/components/dashboard/dashboard-grid";
import { CleaningOverview } from "@/components/home/cleaning-overview";
import { CleaningToday } from "@/components/home/cleaning-today";
import { GettingStartedCard } from "@/components/home/getting-started";
import { requireWorkspaceContext } from "@/lib/workspace";
import { gettingStarted } from "@/server/getting-started";

export const metadata: Metadata = { title: "Accueil" };

function greeting(hour: number): string {
  if (hour < 5 || hour >= 18) return "Bonsoir";
  return "Bonjour";
}

export default async function HomePage() {
  const context = await requireWorkspaceContext();
  const { user, organization, role } = context;
  // Premiers pas : pour qui configure l'espace (propriétaire, administrateur).
  const start =
    role.systemKey === "owner" || role.systemKey === "admin" ? await gettingStarted(context) : null;
  const { locale, timezone } = organization.preferences;
  const now = new Date();
  const hour = Number(
    new Intl.DateTimeFormat("fr-FR", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: timezone,
    }).format(now),
  );
  const today = new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: timezone,
  }).format(now);
  const firstName = user.name.split(" ")[0] ?? user.name;
  // Vue « propreté » en tête d'accueil quand le module est actif et consultable.
  const cleaning =
    organization.modules.includes("cleaning") && can(role.permissions, "cleaning", "view");

  const updateScope = grantedScope(role.permissions, "cleaning", "update");
  const isManager = updateScope === "all" || updateScope === "team";

  return (
    <div className="mx-auto w-full max-w-[2400px] space-y-6 px-4 py-6 sm:px-8 sm:py-8">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground first-letter:uppercase">
          {today} · {organization.name}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {greeting(hour)} {firstName}
        </h1>
      </header>
      {start ? <GettingStartedCard organizationId={organization.id} data={start} /> : null}
      {cleaning && isManager ? <CleaningToday /> : null}
      {cleaning ? <CleaningOverview /> : null}
      {cleaning ? (
        <h2 className="pt-2 text-lg font-semibold tracking-tight">Mes indicateurs</h2>
      ) : null}
      <DashboardGrid />
    </div>
  );
}
