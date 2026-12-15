"use client";

import { INTERVENTION_STATUSES, recordPath } from "@quercy/core";
import { initials } from "@quercy/ui/components/avatar";
import { Button } from "@quercy/ui/components/button";
import { Skeleton } from "@quercy/ui/components/skeleton";
import { cn } from "@quercy/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CalendarDaysIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  MapPinIcon,
  PlusIcon,
  SparklesIcon,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { useTRPC } from "@/lib/trpc";

type Tone = "info" | "primary" | "success" | "warning" | "danger" | "neutral";

/** Pastille douce : fond teinté, texte foncé de la même famille. */
const CHIP: Record<Tone, string> = {
  info: "bg-info/12 text-info-text",
  primary: "bg-primary/12 text-primary",
  success: "bg-success/14 text-success-text",
  warning: "bg-warning/18 text-warning-text",
  danger: "bg-destructive/12 text-destructive-text",
  neutral: "bg-muted text-secondary-foreground",
};
const DOT: Record<Tone, string> = {
  info: "bg-info",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
  neutral: "bg-muted-foreground/50",
};

const STATUS = Object.fromEntries(INTERVENTION_STATUSES.map((s) => [s.value, s]));
const SEVERITY: Record<string, { label: string; tone: Tone }> = {
  critical: { label: "Critique", tone: "danger" },
  high: { label: "Haute", tone: "warning" },
  normal: { label: "Normale", tone: "info" },
  low: { label: "Faible", tone: "neutral" },
};
const PALETTE = [
  { dot: "bg-chart-1", soft: "bg-chart-1/15 text-foreground" },
  { dot: "bg-chart-2", soft: "bg-chart-2/20 text-foreground" },
  { dot: "bg-chart-3", soft: "bg-chart-3/20 text-foreground" },
  { dot: "bg-chart-4", soft: "bg-chart-4/20 text-foreground" },
  { dot: "bg-chart-5", soft: "bg-chart-5/20 text-foreground" },
  { dot: "bg-chart-6", soft: "bg-chart-6/20 text-foreground" },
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

/** Couleur stable par personne, pour reconnaître un agent d'un coup d'œil. */
function colorOf(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length]!;
}

function minutesOf(time: string | null): number | null {
  const match = time?.match(/^(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function Chip({
  tone,
  children,
  dot = true,
}: {
  tone: Tone;
  children: React.ReactNode;
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap",
        CHIP[tone],
      )}
    >
      {dot ? <span className={cn("size-1.5 rounded-full", DOT[tone])} /> : null}
      {children}
    </span>
  );
}

function Panel({ className, ...props }: React.ComponentProps<"section">) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-12px_rgb(0_0_0/0.08)] sm:p-6",
        className,
      )}
      {...props}
    />
  );
}

function PanelTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <h3 className="text-[15px] font-semibold tracking-tight">{children}</h3>
      {aside}
    </div>
  );
}

function Avatar({ name, size = "md" }: { name: string | null; size?: "md" | "lg" }) {
  const color = name ? colorOf(name) : PALETTE[5]!;
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold",
        size === "lg" ? "size-12 text-base" : "size-9 text-xs",
        color.soft,
      )}
      title={name ?? "Sans agent"}
    >
      {name ? initials(name) : "?"}
    </span>
  );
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
      <div className="grid gap-5 xl:grid-cols-3">
        <Skeleton className="h-80 rounded-2xl xl:col-span-2" />
        <Skeleton className="h-80 rounded-2xl" />
        <Skeleton className="h-[28rem] rounded-2xl xl:col-span-2" />
        <Skeleton className="h-[28rem] rounded-2xl" />
      </div>
    );
  }

  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const byDay = new Map<string, typeof data.interventions>();
  for (const i of data.interventions) byDay.set(i.day, [...(byDay.get(i.day) ?? []), i]);
  const dayItems = byDay.get(selected) ?? [];
  const isPast = (day: string, time: string | null) => {
    if (day !== today) return day < today;
    const start = minutesOf(time);
    return start !== null && start < nowMinutes;
  };
  const next =
    data.interventions.find(
      (i) =>
        ["planned", "rescheduled", "in_progress"].includes(i.status) &&
        (i.status === "in_progress" || !isPast(i.day, i.startTime)),
    ) ?? null;
  const first = data.days[0]!;
  const last = data.days[6]!;
  const weekLabel = `${fmt(first, { day: "numeric" })} au ${fmt(last, { day: "numeric", month: "long" })}`;
  const isCurrentWeek = data.days.includes(today);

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
      tone: data.stages.toHandle ? "danger" : "warning",
      hint: data.stages.toHandle ? "Manqués ou à reprendre" : "Aucun souci signalé",
    },
  ];
  const steps = [
    { label: "Planification", value: data.total },
    { label: "Sur place", value: data.stages.inProgress + data.stages.done },
    { label: "Réalisation", value: data.stages.done },
    { label: "Facturation", value: data.stages.invoiced },
  ];
  // Étape où l'essentiel du travail reste à faire.
  const current =
    data.total === 0
      ? 0
      : data.stages.done === 0
        ? 1
        : data.stages.invoiced < data.stages.done
          ? 3
          : 2;

  const perDot = Math.max(1, Math.ceil(data.total / MAX_DOTS));
  const dots = data.clients.flatMap((c, index) =>
    Array.from({ length: Math.ceil(c.count / perDot) }, () => index),
  );
  const top = data.clients[0];

  return (
    <div className="space-y-5">
      {/* Barre d'en-tête : semaine, retour à aujourd'hui, action principale. */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-full border border-border bg-card p-1 shadow-xs">
          <button
            type="button"
            className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Semaine précédente"
            onClick={() => setWeek(shift(data.weekStart, -7))}
          >
            <ChevronLeftIcon className="size-4" />
          </button>
          <span className="flex items-center gap-2 px-2 text-sm font-medium">
            <CalendarDaysIcon className="size-4 text-muted-foreground" />
            Semaine du {weekLabel}
          </span>
          <button
            type="button"
            className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Semaine suivante"
            onClick={() => setWeek(shift(data.weekStart, 7))}
          >
            <ChevronRightIcon className="size-4" />
          </button>
        </div>
        {isCurrentWeek ? (
          <span className="rounded-full bg-muted px-3 py-1.5 text-xs font-medium text-secondary-foreground">
            Semaine en cours
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setWeek(today)}
            className="rounded-full bg-muted px-3 py-1.5 text-xs font-medium text-secondary-foreground hover:bg-accent"
          >
            Revenir à aujourd'hui
          </button>
        )}
        <Button asChild className="ml-auto h-9 rounded-full px-4">
          <Link href="/nettoyage/planning">
            <PlusIcon className="size-4" />
            Planifier un passage
          </Link>
        </Button>
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="min-w-0 space-y-5 xl:col-span-2">
          {/* Passages par étape. */}
          <Panel>
            <PanelTitle
              aside={
                <>
                  <Chip tone="primary">{plural(data.total, "passage")}</Chip>
                  {data.plannedMinutes ? (
                    <span className="ml-auto flex items-center gap-1.5 text-sm text-muted-foreground">
                      <ClockIcon className="size-4" />
                      {duration(data.plannedMinutes)} de travail prévu
                    </span>
                  ) : null}
                </>
              }
            >
              Passages
            </PanelTitle>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {tiles.map((tile) => (
                <div
                  key={tile.label}
                  className="rounded-xl border border-border bg-background/60 p-4 transition-colors hover:bg-muted/40"
                >
                  <Chip tone={tile.tone}>{tile.label}</Chip>
                  <p className="mt-4 text-3xl font-semibold tracking-tight tabular-nums">
                    {tile.value}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{tile.hint}</p>
                </div>
              ))}
            </div>
            <ol className="mt-6 grid grid-cols-4 gap-1">
              {steps.map((step, index) => {
                const done = index < current;
                const active = index === current;
                return (
                  <li key={step.label} className="flex min-w-0 flex-col gap-2">
                    <div className="flex items-center gap-1">
                      <span
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                          done && "bg-primary text-primary-foreground",
                          active && "bg-primary/15 text-primary ring-2 ring-primary",
                          !done && !active && "bg-muted text-muted-foreground",
                        )}
                        aria-current={active ? "step" : undefined}
                      >
                        {done ? <CheckIcon className="size-3.5" /> : index + 1}
                      </span>
                      {index < steps.length - 1 ? (
                        <span
                          className={cn(
                            "h-0.5 flex-1 rounded-full",
                            done ? "bg-primary" : "bg-border",
                          )}
                        />
                      ) : null}
                    </div>
                    <span
                      className={cn(
                        "truncate text-xs",
                        active ? "font-semibold text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {step.label}
                      <span className="ml-1 tabular-nums opacity-70">{step.value}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          </Panel>

          {/* Agenda de la semaine. */}
          <Panel>
            <PanelTitle aside={<span className="text-sm text-muted-foreground">{weekLabel}</span>}>
              Cette semaine
            </PanelTitle>
            <div className="grid grid-cols-7 gap-1.5">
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
                      "flex flex-col items-center gap-1 rounded-xl py-2.5 transition-colors",
                      active ? "bg-foreground text-background shadow-sm" : "hover:bg-muted",
                    )}
                  >
                    <span
                      className={cn(
                        "text-[11px] capitalize",
                        active ? "opacity-80" : "text-muted-foreground",
                      )}
                    >
                      {fmt(day, { weekday: "short" }).replace(".", "")}
                    </span>
                    <span
                      className={cn(
                        "text-lg font-semibold tabular-nums",
                        day === today && !active && "text-primary",
                      )}
                    >
                      {fmt(day, { day: "numeric" })}
                    </span>
                    <span className="flex h-1.5 gap-0.5" aria-hidden>
                      {Array.from({ length: Math.min(count, 3) }, (_, i) => (
                        <span
                          key={i}
                          className={cn(
                            "size-1.5 rounded-full",
                            active ? "bg-background/80" : "bg-primary/70",
                          )}
                        />
                      ))}
                    </span>
                    <span className="sr-only">{plural(count, "passage")}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5">
              <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {fmt(selected, { weekday: "long", day: "numeric", month: "long" })} ·{" "}
                {plural(dayItems.length, "passage")}
              </p>
              {dayItems.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border py-10 text-center">
                  <SparklesIcon className="size-5 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">
                    Journée libre, aucun passage prévu.
                  </p>
                </div>
              ) : (
                <ul className="space-y-1">
                  {dayItems.map((item) => {
                    const status = STATUS[item.status];
                    const past = isPast(item.day, item.startTime);
                    return (
                      <li key={item.id}>
                        <Link
                          href={recordPath("intervention", item.id)}
                          className="group flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted/60"
                        >
                          <span className="w-12 shrink-0">
                            <span className="block text-sm font-semibold tabular-nums">
                              {item.startTime ?? "—"}
                            </span>
                            <span className="block text-[11px] text-muted-foreground">
                              {duration(item.durationMinutes)}
                            </span>
                          </span>
                          <Avatar name={item.agentName} />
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
                          <span className="hidden sm:block">
                            {past && item.status === "planned" ? (
                              <Chip tone="neutral" dot={false}>
                                Passé
                              </Chip>
                            ) : (
                              <Chip tone={(status?.tone as Tone | undefined) ?? "neutral"}>
                                {status?.label ?? item.status}
                              </Chip>
                            )}
                          </span>
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors group-hover:border-foreground/30 group-hover:text-foreground">
                            <ChevronRightIcon className="size-4" />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          {/* Prochain passage, mis en avant. */}
          <Panel>
            <PanelTitle
              aside={
                next?.status === "in_progress" ? (
                  <span className="ml-auto">
                    <Chip tone="primary">En cours</Chip>
                  </span>
                ) : null
              }
            >
              Prochain passage
            </PanelTitle>
            {next ? (
              <Link href={recordPath("intervention", next.id)} className="group block">
                <div className="flex items-center gap-3">
                  <Avatar name={next.agentName} size="lg" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{next.siteName ?? next.title}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {next.agentName ?? "Aucun agent prévu"}
                    </p>
                  </div>
                  <span className="rounded-xl bg-primary/10 px-3 py-2 text-center text-primary">
                    <span className="block text-lg leading-none font-semibold tabular-nums">
                      {next.startTime ?? "—"}
                    </span>
                    <span className="mt-1 block text-[11px] font-medium">
                      {next.day === today
                        ? "Aujourd'hui"
                        : fmt(next.day, { weekday: "short", day: "numeric" })}
                    </span>
                  </span>
                </div>
                <dl className="mt-5 divide-y divide-border rounded-xl border border-border text-sm">
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <dt className="text-muted-foreground">Client</dt>
                    <dd className="truncate font-medium">{next.companyName ?? "—"}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <dt className="flex items-center gap-1.5 text-muted-foreground">
                      <MapPinIcon className="size-3.5" /> Ville
                    </dt>
                    <dd className="truncate font-medium">{next.city ?? "—"}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <dt className="text-muted-foreground">Durée</dt>
                    <dd className="font-medium">{duration(next.durationMinutes) || "—"}</dd>
                  </div>
                </dl>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary group-hover:underline">
                  Voir la fiche <ArrowRightIcon className="size-3.5" />
                </span>
              </Link>
            ) : (
              <p className="text-sm text-muted-foreground">Plus de passage prévu cette semaine.</p>
            )}
          </Panel>

          {data.manager ? (
            <Panel>
              <PanelTitle
                aside={
                  <span className="ml-auto">
                    <Chip tone={data.openAnomalies ? "warning" : "success"}>
                      {data.openAnomalies
                        ? `À traiter · ${data.openAnomalies}`
                        : "Tout est en ordre"}
                    </Chip>
                  </span>
                }
              >
                Anomalies
              </PanelTitle>
              {data.anomalies.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Aucune anomalie ouverte. Les signalements des agents arriveront ici.
                </p>
              ) : (
                <ul className="space-y-2">
                  {data.anomalies.map((a) => {
                    const severity = SEVERITY[a.severity] ?? SEVERITY.normal!;
                    return (
                      <li
                        key={a.id}
                        className="flex items-center gap-3 rounded-xl border border-border p-3"
                      >
                        <span
                          className={cn(
                            "flex size-9 shrink-0 items-center justify-center rounded-lg",
                            CHIP[severity.tone],
                          )}
                        >
                          <AlertTriangleIcon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{a.typeLabel}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {a.siteName ?? "Site non précisé"}
                          </span>
                        </span>
                        <Chip tone={severity.tone}>{severity.label}</Chip>
                      </li>
                    );
                  })}
                </ul>
              )}
              <Link
                href="/nettoyage/anomalies"
                className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                Toutes les anomalies <ArrowRightIcon className="size-3.5" />
              </Link>
            </Panel>
          ) : null}

          {/* Répartition des passages par client. */}
          <Panel>
            <PanelTitle>Répartition par client</PanelTitle>
            {data.total === 0 ? (
              <p className="text-sm text-muted-foreground">Aucun passage cette semaine.</p>
            ) : (
              <>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tracking-tight tabular-nums">
                    {data.total}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    passages{perDot > 1 ? ` · 1 point = ${perDot}` : ""}
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-[repeat(12,minmax(0,1fr))] gap-1.5" aria-hidden>
                  {dots.map((client, index) => (
                    <span
                      key={index}
                      className={cn(
                        "aspect-square rounded-full",
                        PALETTE[client % PALETTE.length]!.dot,
                      )}
                    />
                  ))}
                </div>
                <ul className="mt-5 space-y-2.5 text-sm">
                  {data.clients.map((c, index) => (
                    <li key={c.name} className="flex items-center gap-2.5">
                      <span
                        className={cn(
                          "size-2.5 shrink-0 rounded-full",
                          PALETTE[index % PALETTE.length]!.dot,
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {Math.round((c.count / data.total) * 100)} %
                      </span>
                      <span className="w-6 text-right font-medium tabular-nums">{c.count}</span>
                    </li>
                  ))}
                </ul>
                {top ? (
                  <p className="mt-5 rounded-xl bg-muted/60 p-3 text-sm text-secondary-foreground">
                    <span className="font-medium text-foreground">{top.name}</span> représente{" "}
                    {Math.round((top.count / data.total) * 100)} % des passages de la semaine.
                  </p>
                ) : null}
              </>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
