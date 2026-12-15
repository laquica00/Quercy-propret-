"use client";

import { INTERVENTION_STATUSES, recordPath } from "@quercy/core";
import { initials } from "@quercy/ui/components/avatar";
import { Badge } from "@quercy/ui/components/badge";
import { Button } from "@quercy/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@quercy/ui/components/card";
import { Skeleton } from "@quercy/ui/components/skeleton";
import { cn } from "@quercy/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CalendarRangeIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  MapPinIcon,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { useTRPC } from "@/lib/trpc";

type Tone = "info" | "primary" | "success" | "warning" | "danger" | "neutral";

const STATUS = Object.fromEntries(INTERVENTION_STATUSES.map((s) => [s.value, s]));
const SEVERITY: Record<string, { label: string; tone: Tone }> = {
  critical: { label: "Critique", tone: "danger" },
  high: { label: "Haute", tone: "warning" },
  normal: { label: "Normale", tone: "info" },
  low: { label: "Faible", tone: "neutral" },
};
const CLIENT_COLORS = [
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-3",
  "bg-chart-4",
  "bg-chart-5",
  "bg-chart-6",
];
const MAX_DOTS = 60;

function todayKey(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()))
    .toISOString()
    .slice(0, 10);
}

function shift(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function fmt(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00.000Z`),
  );
}

function duration(minutes: number | null): string {
  if (!minutes) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
}

/**
 * Accueil du module propreté : passages de la semaine par étape, agenda jour par jour,
 * prochain passage, anomalies à traiter et répartition par client.
 */
export function CleaningOverview() {
  const trpc = useTRPC();
  const today = todayKey();
  const [week, setWeek] = React.useState(today);
  const [selected, setSelected] = React.useState(today);
  const query = useQuery({
    ...trpc.cleaning.overview.queryOptions({ week }),
    placeholderData: (previous) => previous,
  });
  const data = query.data;

  // Garde un jour choisi dans la semaine affichée.
  React.useEffect(() => {
    if (data && !data.days.includes(selected)) {
      setSelected(data.days.includes(today) ? today : data.days[0]!);
    }
  }, [data, selected, today]);

  if (!data) {
    return (
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-72 lg:col-span-2" />
        <Skeleton className="h-72" />
        <Skeleton className="h-96 lg:col-span-2" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  const byDay = new Map<string, typeof data.interventions>();
  for (const i of data.interventions) byDay.set(i.day, [...(byDay.get(i.day) ?? []), i]);
  const dayItems = byDay.get(selected) ?? [];
  const next = data.interventions.find(
    (i) => i.day >= today && ["planned", "rescheduled", "in_progress"].includes(i.status),
  );
  const first = data.days[0]!;
  const last = data.days[6]!;
  const weekLabel = `${fmt(first, { day: "numeric" })} au ${fmt(last, { day: "numeric", month: "long" })}`;

  const tiles: { label: string; value: number; tone: Tone; hint: string }[] = [
    {
      label: "Planifiés",
      value: data.stages.planned,
      tone: "info",
      hint: data.stages.planned ? "À venir cette semaine" : "Rien en attente",
    },
    {
      label: "En cours",
      value: data.stages.inProgress,
      tone: "primary",
      hint: data.stages.inProgress ? "Agents sur place" : "Personne sur place",
    },
    {
      label: "Réalisés",
      value: data.stages.done,
      tone: "success",
      hint:
        data.completionRate === null
          ? "Aucun passage échu"
          : `${data.completionRate} % des passages échus`,
    },
    {
      label: "À traiter",
      value: data.stages.toHandle,
      tone: data.stages.toHandle ? "danger" : "neutral",
      hint: data.stages.toHandle ? "Manqués, accès impossibles, à reprendre" : "Aucun souci",
    },
  ];
  const steps = [
    { label: "Planification", value: data.total },
    { label: "Passage", value: data.stages.inProgress + data.stages.done },
    { label: "Réalisation", value: data.stages.done },
    { label: "Facturation", value: data.stages.invoiced },
  ];
  // Étape où l'essentiel du travail reste à faire.
  const current = data.stages.done === 0 ? 1 : data.stages.invoiced < data.stages.done ? 3 : 2;

  const perDot = Math.max(1, Math.ceil(data.total / MAX_DOTS));
  const dots = data.clients.flatMap((c, index) =>
    Array.from({ length: Math.ceil(c.count / perDot) }, () => index),
  );
  const top = data.clients[0];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Semaine précédente"
            onClick={() => setWeek(shift(data.weekStart, -7))}
          >
            <ChevronLeftIcon />
          </Button>
          <Badge variant="outline" className="px-2 py-1">
            <CalendarRangeIcon />
            Semaine du {weekLabel}
          </Badge>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Semaine suivante"
            onClick={() => setWeek(shift(data.weekStart, 7))}
          >
            <ChevronRightIcon />
          </Button>
          {!data.days.includes(today) ? (
            <Button variant="ghost" size="sm" onClick={() => setWeek(today)}>
              Revenir à aujourd'hui
            </Button>
          ) : null}
        </div>
        <Button asChild size="sm" className="ml-auto">
          <Link href="/nettoyage/planning">Ouvrir le planning</Link>
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center gap-2">
              <CardTitle className="text-base">Passages</CardTitle>
              <Badge variant="primary">{plural(data.total, "passage")}</Badge>
              {data.plannedMinutes ? (
                <span className="ml-auto text-sm text-muted-foreground">
                  {duration(data.plannedMinutes)} de travail prévu
                </span>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {tiles.map((tile) => (
                  <div key={tile.label} className="rounded-md border border-border p-3">
                    <Badge variant={tile.tone}>{tile.label}</Badge>
                    <p className="mt-2 text-2xl font-semibold tabular-nums">{tile.value}</p>
                    <p className="text-xs text-muted-foreground">{tile.hint}</p>
                  </div>
                ))}
              </div>
              <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                {steps.map((step, index) => (
                  <li key={step.label} className="flex items-center gap-2">
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-1",
                        index === current
                          ? "bg-primary text-primary-foreground"
                          : index < current
                            ? "text-foreground"
                            : "text-muted-foreground",
                      )}
                      aria-current={index === current ? "step" : undefined}
                    >
                      {step.label} <span className="tabular-nums opacity-70">{step.value}</span>
                    </span>
                    {index < steps.length - 1 ? (
                      <ArrowRightIcon className="size-3.5 text-muted-foreground" />
                    ) : null}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center gap-2">
              <CardTitle className="text-base">Cette semaine</CardTitle>
              <span className="text-sm text-muted-foreground">{weekLabel}</span>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-7 gap-1">
                {data.days.map((day) => {
                  const count = byDay.get(day)?.length ?? 0;
                  const active = day === selected;
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => setSelected(day)}
                      aria-pressed={active}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-md py-2 text-xs transition-colors",
                        active ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                        day === today && !active ? "font-semibold text-primary" : "",
                      )}
                    >
                      <span className="capitalize">{fmt(day, { weekday: "short" })}</span>
                      <span className="text-base font-medium tabular-nums">
                        {fmt(day, { day: "numeric" })}
                      </span>
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          count
                            ? active
                              ? "bg-primary-foreground"
                              : "bg-primary"
                            : "bg-transparent",
                        )}
                        aria-hidden
                      />
                      <span className="sr-only">{plural(count, "passage")}</span>
                    </button>
                  );
                })}
              </div>
              {dayItems.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Aucun passage le{" "}
                  {fmt(selected, { weekday: "long", day: "numeric", month: "long" })}.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {dayItems.map((item) => {
                    const status = STATUS[item.status];
                    return (
                      <li key={item.id}>
                        <Link
                          href={recordPath("intervention", item.id)}
                          className="flex items-center gap-3 py-2.5 hover:bg-muted/50"
                        >
                          <span className="w-12 shrink-0 text-sm font-medium tabular-nums">
                            {item.startTime ?? "—"}
                          </span>
                          <span
                            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium"
                            title={item.agentName ?? "Sans agent"}
                          >
                            {item.agentName ? initials(item.agentName) : "?"}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">
                              {item.siteName ?? item.title}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {[item.agentName ?? "Sans agent", item.companyName, item.city]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                          <span className="hidden text-xs text-muted-foreground sm:block">
                            {duration(item.durationMinutes)}
                          </span>
                          <Badge variant={(status?.tone as Tone | undefined) ?? "neutral"}>
                            {status?.label ?? item.status}
                          </Badge>
                          <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Prochain passage</CardTitle>
            </CardHeader>
            <CardContent>
              {next ? (
                <Link href={recordPath("intervention", next.id)} className="block space-y-2">
                  <p className="font-medium">{next.siteName ?? next.title}</p>
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <ClockIcon className="size-3.5" />
                    {next.day === today
                      ? "Aujourd'hui"
                      : fmt(next.day, { weekday: "long", day: "numeric" })}
                    {next.startTime ? ` à ${next.startTime}` : ""}
                    {next.durationMinutes ? ` · ${duration(next.durationMinutes)}` : ""}
                  </p>
                  {next.city || next.companyName ? (
                    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <MapPinIcon className="size-3.5" />
                      {[next.companyName, next.city].filter(Boolean).join(" · ")}
                    </p>
                  ) : null}
                  <p className="text-sm">{next.agentName ?? "Aucun agent prévu"}</p>
                </Link>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Plus de passage prévu cette semaine.
                </p>
              )}
            </CardContent>
          </Card>

          {data.manager ? (
            <Card>
              <CardHeader className="flex-row items-center gap-2">
                <CardTitle className="text-base">Anomalies</CardTitle>
                <Badge variant={data.openAnomalies ? "warning" : "neutral"}>
                  {data.openAnomalies} ouverte{data.openAnomalies > 1 ? "s" : ""}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.anomalies.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Rien à traiter. Tout est en ordre.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {data.anomalies.map((a) => {
                      const severity = SEVERITY[a.severity] ?? SEVERITY.normal!;
                      return (
                        <li key={a.id} className="flex items-start gap-2">
                          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">
                              {a.typeLabel}
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {a.siteName ?? "Site non précisé"}
                            </span>
                          </span>
                          <Badge variant={severity.tone}>{severity.label}</Badge>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <Link
                  href="/nettoyage/anomalies"
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  Toutes les anomalies <ArrowRightIcon className="size-3.5" />
                </Link>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Répartition par client</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.total === 0 ? (
                <p className="text-sm text-muted-foreground">Aucun passage cette semaine.</p>
              ) : (
                <>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-semibold tabular-nums">{data.total}</span>
                    <span className="text-sm text-muted-foreground">
                      passages{perDot > 1 ? ` · 1 point = ${perDot}` : ""}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5" aria-hidden>
                    {dots.map((client, index) => (
                      <span
                        key={index}
                        className={cn(
                          "size-3 rounded-full",
                          CLIENT_COLORS[client % CLIENT_COLORS.length],
                        )}
                      />
                    ))}
                  </div>
                  <ul className="space-y-1.5 text-sm">
                    {data.clients.map((c, index) => (
                      <li key={c.name} className="flex items-center gap-2">
                        <span
                          className={cn(
                            "size-2.5 shrink-0 rounded-full",
                            CLIENT_COLORS[index % CLIENT_COLORS.length],
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                        <span className="text-muted-foreground tabular-nums">{c.count}</span>
                      </li>
                    ))}
                  </ul>
                  {top ? (
                    <p className="text-sm text-muted-foreground">
                      {top.name} représente {Math.round((top.count / data.total) * 100)} % des
                      passages de la semaine.
                    </p>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
