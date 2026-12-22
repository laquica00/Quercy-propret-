import "server-only";

import {
  ENTITIES,
  addDays,
  can,
  dayKey,
  findConflicts,
  parseClock,
  parseDay,
  todayIn,
} from "@quercy/core";

import { filteredListHref } from "@/lib/filter-param";

import { type RecordsCtx, entityContext } from "../records/context";
import { billingPreview } from "./billing";

/** Retard toléré avant de signaler une arrivée non pointée. */
export const LATE_GRACE_MINUTES = 20;
const CONTRACT_NOTICE_DAYS = 60;

export type TodayTone = "danger" | "warning" | "info";

export interface TodayAction {
  key: string;
  tone: TodayTone;
  title: string;
  detail: string;
  href: string;
  amountCents: number | null;
}

/** Minutes écoulées depuis minuit dans un fuseau (jamais celui du serveur). */
export function minutesIn(timeZone: string, now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

const s = (n: number) => (n > 1 ? "s" : "");
const names = (list: (string | null | undefined)[]) => {
  const unique = [...new Set(list.filter((n): n is string => Boolean(n)))];
  return unique.length > 3
    ? `${unique.slice(0, 3).join(", ")} et ${unique.length - 3} autre${s(unique.length - 3)}`
    : unique.join(", ");
};

/**
 * Ce qui demande une décision maintenant (responsables) : retards de pointage, passages sans
 * agent ou confiés à un absent, doublons, absences à valider, argent à encaisser ou à facturer ;
 * et l'équipe du jour, passage par passage.
 */
export async function cleaningToday(ctx: RecordsCtx, now = new Date()) {
  const { scopeWhere } = await entityContext(ctx, "intervention", "view");
  const timeZone = ctx.workspace.organization.preferences.timezone;
  const today = parseDay(todayIn(timeZone, now));
  const todayDay = dayKey(today);
  const minutes = minutesIn(timeZone, now);
  const horizon = addDays(today, 6);

  const [visits, absences, requests] = await Promise.all([
    ctx.db.intervention.findMany({
      where: {
        date: { gte: addDays(today, -7), lte: horizon },
        status: { not: "cancelled" },
        ...scopeWhere,
      },
      select: {
        id: true,
        title: true,
        date: true,
        startTime: true,
        durationMinutes: true,
        status: true,
        checkInAt: true,
        ownerId: true,
        replacementAgentId: true,
        owner: { select: { name: true } },
        replacementAgent: { select: { name: true } },
        site: { select: { name: true } },
      },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
    }),
    ctx.db.absence.findMany({
      where: { status: "approved", startDate: { lte: horizon }, endDate: { gte: today } },
      select: { userId: true, startDate: true, endDate: true },
    }),
    ctx.db.absence.findMany({
      where: { status: "requested", endDate: { gte: today } },
      select: { id: true, user: { select: { name: true } } },
      orderBy: { startDate: "asc" },
    }),
  ]);

  const rows = visits.map((v) => {
    const day = dayKey(v.date);
    const start = parseClock(v.startTime);
    const waiting = ["planned", "rescheduled"].includes(v.status) && !v.checkInAt;
    const agentId = v.replacementAgentId ?? v.ownerId;
    return {
      id: v.id,
      day,
      start,
      startTime: v.startTime,
      durationMinutes: v.durationMinutes,
      status: v.status,
      agentId,
      agentName: v.replacementAgent?.name ?? v.owner?.name ?? null,
      siteName: v.site?.name ?? v.title,
      waiting,
      late:
        waiting &&
        (day < todayDay ||
          (day === todayDay && start !== null && start + LATE_GRACE_MINUTES < minutes)),
      absent:
        agentId !== null &&
        absences.some((a) => a.userId === agentId && v.date >= a.startDate && v.date <= a.endDate),
    };
  });
  const upcoming = rows.filter((r) => r.waiting && r.day >= todayDay);
  const actions: TodayAction[] = [];
  const add = (action: Omit<TodayAction, "amountCents"> & { amountCents?: number }) =>
    actions.push({ amountCents: null, ...action });
  const planning = "/nettoyage/planning";

  const absent = upcoming.filter((r) => r.absent);
  if (absent.length)
    add({
      key: "absent",
      tone: "danger",
      title: `${absent.length} passage${s(absent.length)} confié${s(absent.length)} à un agent absent`,
      detail: `Sites : ${names(absent.map((r) => r.siteName))}`,
      href: "/nettoyage/absences",
    });
  const lateToday = rows.filter((r) => r.late && r.day === todayDay && !r.absent);
  if (lateToday.length)
    add({
      key: "late",
      tone: "danger",
      title: `${lateToday.length} arrivée${s(lateToday.length)} non pointée${s(lateToday.length)}`,
      detail: `À appeler : ${names(lateToday.map((r) => r.agentName ?? r.siteName))}`,
      href: planning,
    });
  const unassigned = upcoming.filter((r) => !r.agentId);
  if (unassigned.length)
    add({
      key: "unassigned",
      tone: unassigned.some((r) => r.day === todayDay) ? "danger" : "warning",
      title: `${unassigned.length} passage${s(unassigned.length)} sans agent d'ici 7 jours`,
      detail: `Sites : ${names(unassigned.map((r) => r.siteName))}`,
      href: planning,
    });
  const conflicts = findConflicts(upcoming);
  if (conflicts.length) {
    const agents = conflicts.map((c) => rows.find((r) => r.agentId === c.agentId)?.agentName);
    add({
      key: "conflict",
      tone: "warning",
      title: `${conflicts.length} chevauchement${s(conflicts.length)} d'horaires`,
      detail: `Prévu à deux endroits à la fois : ${names(agents)}`,
      href: planning,
    });
  }
  if (requests.length)
    add({
      key: "absence_request",
      tone: "warning",
      title: `${requests.length} demande${s(requests.length)} d'absence à valider`,
      detail: names(requests.map((r) => r.user.name)),
      href:
        requests.length === 1 ? `/nettoyage/absences?id=${requests[0]!.id}` : "/nettoyage/absences",
    });
  const forgotten = rows.filter((r) => r.late && r.day < todayDay);
  if (forgotten.length)
    add({
      key: "forgotten",
      tone: "warning",
      title: `${forgotten.length} passage${s(forgotten.length)} passé${s(forgotten.length)} sans pointage`,
      detail: "À marquer réalisés ou manqués avant de facturer",
      href: planning,
    });

  const { modules } = ctx.workspace.organization;
  const permissions = ctx.workspace.role.permissions;
  const sales = ENTITIES.invoice.module;
  if (modules.includes(sales) && can(permissions, sales, "view")) {
    const { scopeWhere: invoiceScope } = await entityContext(ctx, "invoice", "view");
    const [overdue, lastMonth] = await Promise.all([
      ctx.db.salesDocument.findMany({
        where: { kind: "INVOICE", status: "overdue", ...invoiceScope },
        select: { dueCents: true, company: { select: { name: true } } },
        orderBy: { dueCents: "desc" },
      }),
      billingPreview(ctx.organizationId, previousMonth(todayDay)),
    ]);
    if (overdue.length)
      add({
        key: "overdue",
        tone: "danger",
        title: `${overdue.length} facture${s(overdue.length)} en retard de paiement`,
        detail: `À relancer : ${names(overdue.map((i) => i.company?.name))}`,
        href: filteredListHref("invoice", {
          combinator: "and",
          rules: [{ field: "status", operator: "in", value: ["overdue"] }],
        }),
        amountCents: overdue.reduce((sum, i) => sum + i.dueCents, 0),
      });
    const unbilled = lastMonth.clients.filter((c) => !c.invoice && c.totalExclCents > 0);
    if (unbilled.length)
      add({
        key: "unbilled",
        tone: "warning",
        title: `${unbilled.length} client${s(unbilled.length)} à facturer pour ${lastMonth.label}`,
        detail: names(unbilled.map((c) => c.name)),
        href: "/nettoyage/facturation",
        amountCents: unbilled.reduce((sum, c) => sum + c.totalExclCents, 0),
      });
  }

  const { scopeWhere: contractScope } = await entityContext(ctx, "cleaningContract", "view");
  const ending = await ctx.db.cleaningContract.findMany({
    where: {
      status: "active",
      kind: "recurring",
      tacitRenewal: false,
      endDate: { gte: today, lte: addDays(today, CONTRACT_NOTICE_DAYS) },
      ...contractScope,
    },
    select: { id: true, name: true },
    orderBy: { endDate: "asc" },
  });
  if (ending.length)
    add({
      key: "contract_end",
      tone: "info",
      title: `${ending.length} contrat${s(ending.length)} à renouveler sous ${CONTRACT_NOTICE_DAYS} jours`,
      detail: names(ending.map((c) => c.name)),
      href: `/nettoyage/${ENTITIES.cleaningContract.slug}${ending.length === 1 ? `/${ending[0]!.id}` : ""}`,
    });

  const rank: Record<TodayTone, number> = { danger: 0, warning: 1, info: 2 };
  actions.sort((a, b) => rank[a.tone] - rank[b.tone]);

  // Équipe du jour : une ligne par agent, les passages sans agent en tête.
  const team = new Map<
    string,
    { agentId: string | null; name: string; absent: boolean; slots: typeof rows }
  >();
  for (const r of rows.filter((x) => x.day === todayDay)) {
    const key = r.agentId ?? "";
    const line = team.get(key) ?? {
      agentId: r.agentId,
      name: r.agentName ?? "Sans agent",
      absent: r.absent,
      slots: [],
    };
    line.slots.push(r);
    team.set(key, line);
  }
  return {
    day: todayDay,
    minutes,
    actions,
    team: [...team.values()]
      .sort((a, b) => (!a.agentId ? -1 : !b.agentId ? 1 : a.name.localeCompare(b.name, "fr")))
      .map((t) => ({
        ...t,
        plannedMinutes: t.slots.reduce((sum, r) => sum + (r.durationMinutes ?? 0), 0),
        done: t.slots.filter((r) => r.status === "done").length,
        slots: t.slots.map(({ id, start, startTime, durationMinutes, status, siteName, late }) => ({
          id,
          start,
          startTime,
          durationMinutes,
          status,
          siteName,
          late,
        })),
      })),
  };
}

function previousMonth(day: string): string {
  const [y, m] = day.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
}
