import { describe, expect, it } from "vitest";
import { analyseJour, duree, hhmm, projections, prorata, resultat, toMinutes } from "@/lib/pilotage";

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
