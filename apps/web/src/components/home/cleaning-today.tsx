"use client";

import { recordPath } from "@quercy/core";
import { Skeleton } from "@quercy/ui/components/skeleton";
import { cn } from "@quercy/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarX2Icon,
  CheckCircle2Icon,
  ChevronRightIcon,
  ClipboardListIcon,
  ClockAlertIcon,
  FileClockIcon,
  FileTextIcon,
  type LucideIcon,
  ReceiptEuroIcon,
  ShuffleIcon,
  UserRoundPlusIcon,
  UserRoundXIcon,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { useTRPC } from "@/lib/trpc";

const ICONS: Record<string, LucideIcon> = {
  absent: UserRoundXIcon,
  late: ClockAlertIcon,
  unassigned: UserRoundPlusIcon,
  conflict: ShuffleIcon,
  absence_request: CalendarX2Icon,
  forgotten: ClipboardListIcon,
  overdue: ReceiptEuroIcon,
  unbilled: FileTextIcon,
  contract_end: FileClockIcon,
};
const TONES = {
  danger: "bg-destructive/12 text-destructive-text",
  warning: "bg-warning/18 text-warning-text",
  info: "bg-info/12 text-info-text",
};
/** Couleur d'un passage dans la frise ; toujours doublée d'un libellé pour les lecteurs d'écran. */
const SLOT: Record<string, { className: string; label: string }> = {
  done: { className: "bg-success text-background", label: "Réalisé" },
  in_progress: { className: "bg-primary text-primary-foreground", label: "En cours" },
  late: { className: "bg-destructive text-background", label: "Non pointé" },
  problem: { className: "bg-warning/50 text-foreground", label: "À traiter" },
  planned: {
    className: "bg-[color-mix(in_oklab,var(--info)_20%,var(--card))] text-info-text",
    label: "Prévu",
  },
};

const euros = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 0,
});

function hours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h${m ? ` ${String(m).padStart(2, "0")}` : ""}` : `${m} min`;
}

function slotKind(slot: { status: string; late: boolean }): keyof typeof SLOT {
  if (slot.late) return "late";
  if (slot.status === "done" || slot.status === "in_progress") return slot.status;
  return ["missed", "access_impossible", "to_rework"].includes(slot.status) ? "problem" : "planned";
}

interface Timed {
  start: number | null;
  durationMinutes: number | null;
}

/** Range les passages sur des lignes : deux passages qui se chevauchent ne se cachent pas. */
function lanes<T extends Timed>(slots: T[]): { slot: T; lane: number }[] {
  const ends: number[] = [];
  return slots
    .filter((slot) => slot.start !== null)
    .sort((a, b) => a.start! - b.start!)
    .map((slot) => {
      const free = ends.findIndex((end) => end <= slot.start!);
      const lane = free < 0 ? ends.length : free;
      ends[lane] = slot.start! + (slot.durationMinutes ?? 60);
      return { slot, lane };
    });
}

const panel =
  "min-w-0 rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-[0_1px_2px_rgb(0_0_0/0.04),0_8px_24px_-12px_rgb(0_0_0/0.08)] sm:p-6";

/** Responsables : les décisions à prendre maintenant, et l'équipe du jour sur une frise horaire. */
export function CleaningToday() {
  const trpc = useTRPC();
  const [all, setAll] = React.useState(false);
  const { data, isPending } = useQuery({
    ...trpc.cleaning.today.queryOptions(),
    refetchInterval: 60_000,
  });
  if (isPending)
    return (
      <div className="grid gap-5 xl:grid-cols-5">
        <Skeleton className="h-72 rounded-2xl xl:col-span-2" />
        <Skeleton className="h-72 rounded-2xl xl:col-span-3" />
      </div>
    );
  if (!data) return null;

  const visible = all ? data.actions : data.actions.slice(0, 4);
  const slots = data.team.flatMap((t) => t.slots);
  const timed = slots.filter((x) => x.start !== null);
  // Frise de 7 h à 19 h, élargie si des passages débordent.
  const from = Math.min(7, ...timed.map((x) => Math.floor(x.start! / 60))) * 60;
  const to =
    Math.min(
      24,
      Math.max(19, ...timed.map((x) => Math.ceil((x.start! + (x.durationMinutes ?? 60)) / 60))),
    ) * 60;
  const at = (minutes: number) =>
    ((Math.min(to, Math.max(from, minutes)) - from) / (to - from)) * 100;
  const span = (to - from) / 60;
  const step = span > 14 ? 4 : 3;
  const marks = Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => from + i * step * 60);
  const showNow = data.minutes >= from && data.minutes <= to;
  const done = slots.filter((x) => x.status === "done").length;

  return (
    <div className="grid gap-5 xl:grid-cols-5">
      <section className={cn(panel, "xl:col-span-2")} aria-labelledby="a-faire">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 id="a-faire" className="text-[15px] font-semibold tracking-tight">
            À faire maintenant
          </h2>
          {data.actions.length > 0 ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium tabular-nums">
              {data.actions.length}
            </span>
          ) : null}
        </div>
        {data.actions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <CheckCircle2Icon className="size-8 text-success" />
            <p className="font-medium">Rien ne vous attend</p>
            <p className="text-sm text-muted-foreground">
              Retards, absences, factures : tout est à jour.
            </p>
          </div>
        ) : (
          <ul className="-mx-2">
            {visible.map((action) => {
              const Icon = ICONS[action.key] ?? ClipboardListIcon;
              return (
                <li key={action.key}>
                  <Link
                    href={action.href}
                    className="flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-muted/60"
                  >
                    <span
                      className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-xl",
                        TONES[action.tone],
                      )}
                    >
                      <Icon className="size-[18px]" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug font-medium">{action.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {action.detail}
                      </span>
                    </span>
                    {action.amountCents !== null ? (
                      <span className="text-sm font-semibold whitespace-nowrap tabular-nums">
                        {euros.format(action.amountCents / 100)}
                      </span>
                    ) : null}
                    <ChevronRightIcon
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {data.actions.length > 4 ? (
          <button
            type="button"
            onClick={() => setAll(!all)}
            aria-expanded={all}
            className="mt-2 text-sm font-medium text-primary hover:underline"
          >
            {all ? "Réduire" : `Voir les ${data.actions.length - 4} autres`}
          </button>
        ) : null}
      </section>

      <section className={cn(panel, "xl:col-span-3")} aria-labelledby="equipe-jour">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h2 id="equipe-jour" className="text-[15px] font-semibold tracking-tight">
            L'équipe aujourd'hui
          </h2>
          {slots.length > 0 ? (
            <span className="text-sm text-muted-foreground">
              {done} réalisé{done > 1 ? "s" : ""} sur {slots.length}
            </span>
          ) : null}
        </div>
        {slots.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Aucun passage aujourd'hui.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-[minmax(0,6.5rem)_1fr] gap-x-3 sm:grid-cols-[minmax(0,9rem)_1fr]">
              <span />
              <div
                className="relative mb-1 h-4 text-[11px] text-muted-foreground tabular-nums"
                aria-hidden
              >
                {marks.map((mark) => (
                  <span
                    key={mark}
                    className={cn(
                      "absolute",
                      mark === from ? "" : mark >= to ? "-translate-x-full" : "-translate-x-1/2",
                    )}
                    style={{ left: `${at(mark)}%` }}
                  >
                    {mark / 60} h
                  </span>
                ))}
              </div>
              {data.team.map((line) => {
                const untimed = line.slots.filter((x) => x.start === null);
                const placed = lanes(line.slots);
                const rows = Math.max(1, ...placed.map((x) => x.lane + 1));
                return (
                  <React.Fragment key={line.agentId ?? "none"}>
                    <div className="flex min-w-0 flex-col justify-center border-t border-border py-2">
                      <span
                        className={cn(
                          "truncate text-sm font-medium",
                          !line.agentId && "text-destructive-text",
                        )}
                      >
                        {line.name}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {line.absent ? "Absent · " : ""}
                        {hours(line.plannedMinutes)}
                      </span>
                    </div>
                    <div
                      className="relative border-t border-border"
                      style={{ minHeight: `${rows * 2.25 + 1}rem` }}
                    >
                      {marks.map((mark) => (
                        <span
                          key={mark}
                          className="absolute inset-y-0 w-px bg-border/60"
                          style={{ left: `${at(mark)}%` }}
                          aria-hidden
                        />
                      ))}
                      {showNow ? (
                        <span
                          className="absolute inset-y-0 z-10 w-0.5 bg-foreground/60"
                          style={{ left: `${at(data.minutes)}%` }}
                          aria-hidden
                        />
                      ) : null}
                      {placed.map(({ slot, lane }) => {
                        const kind = SLOT[slotKind(slot)]!;
                        const end = slot.start! + (slot.durationMinutes ?? 60);
                        const text = `${slot.startTime} · ${slot.siteName} · ${kind.label}`;
                        return (
                          <Link
                            key={slot.id}
                            href={recordPath("intervention", slot.id)}
                            title={text}
                            aria-label={text}
                            className={cn(
                              "absolute flex h-8 min-w-2 items-center overflow-hidden rounded-lg px-2 text-xs font-medium ring-2 ring-card transition-[filter] hover:brightness-95",
                              kind.className,
                            )}
                            style={{
                              top: `${lane * 2.25 + 0.625}rem`,
                              left: `${at(slot.start!)}%`,
                              width: `${at(end) - at(slot.start!)}%`,
                            }}
                          >
                            <span className="hidden truncate sm:block">{slot.siteName}</span>
                          </Link>
                        );
                      })}
                      {untimed.length > 0 ? (
                        <span className="absolute right-0 bottom-0 bg-card px-1 text-[11px] text-muted-foreground">
                          + {untimed.length} sans heure
                        </span>
                      ) : null}
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
            <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {Object.entries(SLOT)
                .filter(([key]) => slots.some((x) => slotKind(x) === key))
                .map(([key, kind]) => (
                  <li key={key} className="flex items-center gap-1.5">
                    <span className={cn("size-2.5 rounded-sm", kind.className)} aria-hidden />
                    {kind.label}
                  </li>
                ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
