import { prisma } from "@quercy/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { testFixtures } from "./helpers";

const fx = testFixtures("cleaning-overview");
type Api = Awaited<ReturnType<typeof fx.caller>>;

let ownerApi: Api;
let agentApi: Api;

// Semaine passée et figée : tous les passages sont échus.
const week = "2026-01-05";
const day = (offset: number) => new Date(Date.UTC(2026, 0, 5 + offset));

beforeAll(async () => {
  const owner = await fx.user("owner");
  const agent = await fx.user("agent");
  const org = await fx.org("a");
  await fx.member(org.id, owner.id, "owner");
  await fx.member(org.id, agent.id, "worker");
  ownerApi = await fx.caller(owner, org.id);
  agentApi = await fx.caller(agent, org.id);

  const site = await prisma.site.create({
    data: { organizationId: org.id, name: "Résidence Les Tilleuls", city: "Cahors" },
  });
  const big = await prisma.company.create({ data: { organizationId: org.id, name: "Syndic A" } });
  const small = await prisma.company.create({ data: { organizationId: org.id, name: "Syndic B" } });
  const base = { organizationId: org.id, title: "Entretien", siteId: site.id, durationMinutes: 60 };
  await prisma.intervention.createMany({
    data: [
      { ...base, date: day(0), status: "done", companyId: big.id, ownerId: agent.id },
      { ...base, date: day(1), status: "done", companyId: big.id, ownerId: owner.id },
      { ...base, date: day(1), status: "missed", companyId: big.id, ownerId: owner.id },
      { ...base, date: day(2), status: "planned", companyId: small.id, ownerId: owner.id },
      { ...base, date: day(3), status: "cancelled", companyId: small.id, ownerId: owner.id },
      // Hors semaine : ignoré.
      { ...base, date: day(7), status: "done", companyId: big.id, ownerId: owner.id },
    ],
  });
  await prisma.anomaly.createMany({
    data: [
      { organizationId: org.id, siteId: site.id, type: "leak", severity: "normal" },
      { organizationId: org.id, siteId: site.id, type: "door_lock", severity: "critical" },
      { organizationId: org.id, siteId: site.id, type: "pests", status: "resolved" },
    ],
  });
});

afterAll(async () => {
  await fx.cleanup();
  await prisma.$disconnect();
});

describe("accueil propreté", () => {
  it("compte les passages de la semaine par étape et par client", async () => {
    const view = await ownerApi.cleaning.overview({ week: "2026-01-07" });
    expect(view.weekStart).toBe(week);
    expect(view.days).toHaveLength(7);
    expect(view.total).toBe(4); // l'annulé ne compte pas
    expect(view.stages).toEqual({ planned: 1, inProgress: 0, done: 2, toHandle: 1, invoiced: 0 });
    expect(view.completionRate).toBe(50);
    expect(view.plannedMinutes).toBe(240);
    expect(view.interventions).toHaveLength(5);
    expect(view.clients).toEqual([
      { name: "Syndic A", count: 3 },
      { name: "Syndic B", count: 1 },
    ]);
  });

  it("montre aux responsables les anomalies ouvertes, les plus graves d'abord", async () => {
    const view = await ownerApi.cleaning.overview({ week });
    expect(view.manager).toBe(true);
    expect(view.openAnomalies).toBe(2);
    expect(view.anomalies.map((a) => a.typeLabel)).toEqual(["Porte / serrure", "Fuite / eau"]);
  });

  it("un agent ne voit que ses passages et aucune anomalie", async () => {
    const view = await agentApi.cleaning.overview({ week });
    expect(view.total).toBe(1);
    expect(view.manager).toBe(false);
    expect(view.anomalies).toEqual([]);
  });
});
