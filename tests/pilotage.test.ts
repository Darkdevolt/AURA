import { describe, expect, it } from "vitest";
import { analyseJour, duree, hhmm, primeChauffeur, PRIME_DEFAUT, projections, prorata, repartition, resultat, statsZones, toMinutes, zoneOf } from "@/lib/pilotage";

describe("heures", () => {
  it("convertit les heures", () => {
    expect(toMinutes("08:30:00")).toBe(510);
    expect(hhmm(510)).toBe("8h30");
    expect(duree(200)).toBe("3 h 20");
    expect(duree(45)).toBe("45 min");
  });

  it("repère les trous et le retard au démarrage (4/12)", () => {
    const j = analyseJour(["08:40", "14:15", "14:50", "19:39"], ["10:05"]);
    expect(j.first).toBe(520);
    expect(j.retard).toBe(10);
    expect(j.trous).toHaveLength(2);
    expect(j.trous[0]).toMatchObject({ minutes: 335, recharge: true });
    expect(j.trous[1]).toMatchObject({ minutes: 289, recharge: false });
    expect(j.actives).toBe(659 - 335 - 289);
  });

  it("journée sans course", () => {
    expect(analyseJour([]).rides).toBe(0);
  });
});

describe("résultat", () => {
  it("calcule exploitation et net (3/12)", () => {
    const r = resultat({ net: 21259, commissions: 4141, bonus: 0, chargesVariables: 8119, salaire: 3846, pret: 6024 });
    expect(r.courses).toBe(25400);
    expect(r.exploitation).toBe(21259 - 8119 - 3846);
    expect(r.net).toBe(r.exploitation - 6024);
  });

  it("prorata des charges fixes", () => {
    expect(prorata(100000, 6, 26)).toBeCloseTo(23077, 0);
    expect(prorata(100000, 30, 26)).toBe(100000);
  });
});

describe("projections", () => {
  it("trois scénarios ordonnés", () => {
    const s = projections({
      netAcquis: 60000, chargesVariablesAcquises: 24000, joursTravailles: 4, joursOuvresEcoules: 6, joursOuvresRestants: 20,
      netParHeure: 3000, heuresPerduesParJour: 4, salaireMois: 100000, pretMois: 156633,
    });
    expect(s.map((x) => x.key)).toEqual(["prudent", "actuel", "sans_temps_mort"]);
    expect(s[1].netParJour).toBe(15000);
    expect(s[2].netParJour).toBe(15000 + 3 * 3000); // plafonné à 3 h
    expect(s[0].resultatMois).toBeLessThan(s[1].resultatMois);
    // 20 jours ouvrés restants × (4/6) d'activité
    expect(s[1].netMois).toBeCloseTo(60000 + 15000 * (20 * 4) / 6, 0);
  });
});

describe("zones", () => {
  it("classe les adresses", () => {
    expect(zoneOf("Rue MZ-204, 23")).toBe("Mermoz / Sacré-Cœur");
    expect(zoneOf("Mermoz-Sacré-Cœur, Almadies")).toBe("Mermoz / Sacré-Cœur");
    expect(zoneOf("Rue OKM-195, Ouakam, Almadies")).toBe("Ouakam / Ngor / Almadies / Corniche");
    expect(zoneOf("Fann-Point E-Amitié, Plateau")).toBe("Fann / Point E / Amitié");
    expect(zoneOf("Rue du Liban, 58 (Plateau)")).toBe("Plateau (centre-ville)");
    expect(zoneOf("Rue DF-101, 254 (Pikine)")).toMatch(/^Banlieue/);
    expect(zoneOf(null)).toBe("Autres / non classé");
  });

  it("calcule net moyen et enchaînement", () => {
    const s = statsZones([
      { day: "2026-12-01", at_time: "10:00", net: 1200, amount_paid: 1400, pickup: "Rue MZ-1" },
      { day: "2026-12-01", at_time: "10:20", net: 900, amount_paid: 1000, pickup: "Rue MZ-2" },
      { day: "2026-12-01", at_time: "13:00", net: 3000, amount_paid: 3600, pickup: "Yoff" },
    ]);
    const mz = s.find((z) => z.zone.startsWith("Mermoz"))!;
    expect(mz.courses).toBe(2);
    expect(mz.petites).toBe(1);
    expect(mz.enchainement).toBe(20); // le trou de 160 min vers Yoff n'est pas compté
    expect(s[0].zone).toBe("Yoff / Ouest Foire / Aéroport");
  });
});

describe("répartition du bénéfice", () => {
  const base = { cibleCoffre: 280000, cibleReserve: 300000, du: 313266 };
  it("rien à répartir en cas de perte", () => {
    expect(repartition({ ...base, benefice: -5000, coffre: 0, reserve: 0 })).toEqual({ garderCoffre: 0, versReserve: 0, versProprietaire: 0, rembourseFrais: 0 });
  });
  it("remplit d'abord le coffre puis la réserve", () => {
    expect(repartition({ ...base, benefice: 100000, coffre: 230000, reserve: 0 })).toEqual({ garderCoffre: 50000, versReserve: 50000, versProprietaire: 0, rembourseFrais: 0 });
  });
  it("partage ensuite moitié-moitié, plafonné à ce qui est dû", () => {
    expect(repartition({ ...base, benefice: 100000, coffre: 300000, reserve: 300000 })).toEqual({ garderCoffre: 0, versReserve: 50000, versProprietaire: 50000, rembourseFrais: 0 });
    expect(repartition({ ...base, du: 10000, benefice: 100000, coffre: 300000, reserve: 300000 })).toEqual({ garderCoffre: 0, versReserve: 90000, versProprietaire: 10000, rembourseFrais: 0 });
  });
  it("rembourse les avances de frais avant la réserve", () => {
    // coffre à compléter de 20 000, puis 20 000 d'avances de frais, puis réserve
    expect(repartition({ ...base, benefice: 60000, coffre: 236633, cibleCoffre: 256633, reserve: 0, avancesFrais: 20000 }))
      .toEqual({ garderCoffre: 20000, versReserve: 20000, versProprietaire: 20000, rembourseFrais: 20000 });
    expect(repartition({ ...base, benefice: 30000, coffre: 256633, cibleCoffre: 256633, reserve: 0, avancesFrais: 20000 }))
      .toEqual({ garderCoffre: 0, versReserve: 10000, versProprietaire: 20000, rembourseFrais: 20000 });
  });
});

describe("autres charges fixes", () => {
  it("retire le parking du résultat d'exploitation", () => {
    const r = resultat({ net: 300000, commissions: 50000, bonus: 0, chargesVariables: 100000, salaire: 100000, pret: 156633, autresFixes: 30000 });
    expect(r.autresFixes).toBe(30000);
    expect(r.exploitation).toBe(70000);
    expect(r.net).toBe(70000 - 156633);
  });
  it("le compte dans les projections", () => {
    const base = { netAcquis: 100000, chargesVariablesAcquises: 30000, joursTravailles: 4, joursOuvresEcoules: 4, joursOuvresRestants: 0, netParHeure: 0, heuresPerduesParJour: 0, salaireMois: 100000, pretMois: 156633 };
    const sans = projections(base)[1].resultatMois;
    const avec = projections({ ...base, autresFixesMois: 30000 })[1].resultatMois;
    expect(sans - avec).toBe(30000);
  });
});

describe("prime du chauffeur", () => {
  const regle = PRIME_DEFAUT; // 30 000 F / jour, 25 %
  it("25 % de ce qui dépasse 30 000 F par jour en moyenne", () => {
    // 26 jours à 35 000 F de moyenne : 25 % × 5 000 × 26
    expect(primeChauffeur({ total: 35000 * 26, jours: 26, ...regle }).prime).toBe(32500);
    expect(primeChauffeur({ total: 40000 * 26, jours: 26, ...regle }).prime).toBe(65000);
  });
  it("rien sous le seuil, et ce qu'il manque par jour", () => {
    const p = primeChauffeur({ total: 253167, jours: 11, ...regle });
    expect(p.prime).toBe(0);
    expect(p.moyenne).toBeCloseTo(23015.18, 1);
    expect(p.manqueParJour).toBeCloseTo(30000 - 23015.18, 1);
  });
  it("aucun jour travaillé", () => {
    expect(primeChauffeur({ total: 0, jours: 0, ...regle }).prime).toBe(0);
  });
  it("seuil et taux modifiables", () => {
    expect(primeChauffeur({ total: 35000 * 20, jours: 20, seuil: 25000, taux: 10 }).prime).toBe(20000);
  });
  it("est retirée du résultat d'exploitation", () => {
    const r = resultat({ net: 900000, commissions: 0, bonus: 10000, chargesVariables: 100000, salaire: 100000, pret: 156633, prime: 32500 });
    expect(r.prime).toBe(32500);
    expect(r.exploitation).toBe(910000 - 100000 - 100000 - 32500);
  });
  it("est projetée sur le mois complet", () => {
    // 10 jours à 35 000 F, 16 jours à venir au même rythme → 26 jours à 35 000 F
    const s = projections({
      netAcquis: 350000, chargesVariablesAcquises: 0, joursTravailles: 10, joursOuvresEcoules: 10, joursOuvresRestants: 16,
      netParHeure: 0, heuresPerduesParJour: 0, salaireMois: 100000, pretMois: 0, prime: regle,
    });
    expect(s[1].joursMois).toBe(26);
    expect(s[1].prime).toBe(32500);
    expect(s[1].resultatMois).toBe(35000 * 26 - 100000 - 32500);
    // prudent : 16 jours à 29 750 F → moyenne du mois 31 769 F → 25 % × 46 000
    expect(s[0].prime).toBe(11500);
  });
});
