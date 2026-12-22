import { addDays } from "@quercy/core";
import { forTenant, prisma } from "@quercy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { cleaningToday, minutesIn } from "../cleaning/today";
import { resolveWorkspace } from "../workspace";
import { testFixtures } from "./helpers";

const fx = testFixtures("cleaning-today");
type Ctx = Parameters<typeof cleaningToday>[0];

// Mercredi 7 janvier 2026, 10 h à Paris (9 h UTC).
const now = new Date("2026-01-07T09:00:00.000Z");
const today = new Date("2026-01-07T00:00:00.000Z");
let ownerApi: Awaited<ReturnType<typeof fx.caller>>;
let workerApi: Awaited<ReturnType<typeof fx.caller>>;
let ctx: Ctx;

beforeAll(async () => {
  const owner = await fx.user("owner");
  const agent = await fx.user("agent");
  const sick = await fx.user("sick");
  const org = await fx.org("a");
  const other = await fx.org("b");
  await fx.member(org.id, owner.id, "owner");
  await fx.member(org.id, agent.id, "worker");
  await fx.member(org.id, sick.id, "worker");
  ownerApi = await fx.caller(owner, org.id);
  workerApi = await fx.caller(agent, org.id);
  const workspace = await resolveWorkspace(owner.id, org.id);
  ctx = {
    db: forTenant(org.id),
    user: owner,
    organizationId: org.id,
    workspace: workspace!,
    headers: new Headers(),
  };

  const site = await prisma.site.create({ data: { organizationId: org.id, name: "Mairie" } });
  const company = await prisma.company.create({
    data: { organizationId: org.id, name: "Syndic A" },
  });
  const base = {
    organizationId: org.id,
    title: "Entretien",
    siteId: site.id,
    durationMinutes: 60,
  };
  await prisma.intervention.createMany({
    data: [
      // 8 h, non pointé à 10 h : en retard.
      { ...base, date: today, startTime: "08:00", ownerId: agent.id },
      // 9 h 50 : encore dans la tolérance de 20 minutes.
      { ...base, date: today, startTime: "09:50", ownerId: agent.id },
      // Demain : deux passages qui se chevauchent.
      { ...base, date: addDays(today, 1), startTime: "14:00", ownerId: agent.id },
      { ...base, date: addDays(today, 1), startTime: "14:30", ownerId: agent.id },
      { ...base, date: addDays(today, 2), startTime: "08:00" },
      { ...base, date: addDays(today, 3), startTime: "08:00", ownerId: sick.id },
      // Remplacé : l'absence ne pose plus de problème.
      {
        ...base,
        date: addDays(today, 4),
        startTime: "08:00",
        ownerId: sick.id,
        replacementAgentId: agent.id,
      },
      { ...base, date: addDays(today, -1), startTime: "08:00", ownerId: agent.id },
      // Autre entreprise : jamais visible.
      { organizationId: other.id, title: "Ailleurs", date: today, startTime: "07:00" },
    ],
  });
  await prisma.absence.createMany({
    data: [
      {
        organizationId: org.id,
        userId: sick.id,
        status: "approved",
        startDate: addDays(today, 2),
        endDate: addDays(today, 5),
      },
      {
        organizationId: org.id,
        userId: agent.id,
        status: "requested",
        startDate: addDays(today, 10),
        endDate: addDays(today, 12),
      },
    ],
  });
  await prisma.salesDocument.create({
    data: {
      organizationId: org.id,
      kind: "INVOICE",
      status: "overdue",
      companyId: company.id,
      dueCents: 45_000,
    },
  });
});

afterAll(async () => {
  await fx.cleanup();
  await prisma.$disconnect();
});

describe("à faire maintenant", () => {
  it("lit l'heure dans le fuseau de l'entreprise", () => {
    expect(minutesIn("Europe/Paris", now)).toBe(600);
  });

  it("signale chaque blocage, le plus urgent d'abord", async () => {
    const view = await cleaningToday(ctx, now);
    const titles = Object.fromEntries(view.actions.map((a) => [a.key, a.title]));
    expect(titles).toEqual({
      absent: "1 passage confié à un agent absent",
      late: "1 arrivée non pointée",
      overdue: "1 facture en retard de paiement",
      unassigned: "1 passage sans agent d'ici 7 jours",
      conflict: "1 chevauchement d'horaires",
      absence_request: "1 demande d'absence à valider",
      forgotten: "1 passage passé sans pointage",
    });
    expect(view.actions.slice(0, 3).every((a) => a.tone === "danger")).toBe(true);
    expect(view.actions.find((a) => a.key === "overdue")?.amountCents).toBe(45_000);
  });

  it("montre l'équipe du jour, sans les passages d'une autre entreprise", async () => {
    const view = await cleaningToday(ctx, now);
    expect(view.team).toHaveLength(1);
    expect(view.team[0]).toMatchObject({ plannedMinutes: 120, done: 0, absent: false });
    expect(view.team[0]!.slots.map((x) => x.late)).toEqual([true, false]);
  });

  it("reste réservé aux responsables", async () => {
    expect(await ownerApi.cleaning.today()).not.toBeNull();
    expect(await workerApi.cleaning.today()).toBeNull();
  });
});
