import { describe, expect, it } from "vitest";
import { annualCost, detectSubscriptions, normDesc } from "../src/lib/subscriptions";

describe("assinaturas", () => {
  it("custo anual pela frequência", () => {
    expect(annualCost(3990, "monthly")).toBe(47880);
    expect(annualCost(1000, "weekly")).toBe(52000);
    expect(annualCost(19900, "yearly")).toBe(19900);
  });

  it("detecta cobranças parecidas em 3 meses seguidos e ignora o resto", () => {
    expect(normDesc("NETFLIX.COM 11/03")).toBe("netflix com");
    const tx = [
      { description: "NETFLIX.COM 08/12", amount: 3990, refMonth: "2026-08" },
      { description: "Netflix.com 09/12", amount: 3990, refMonth: "2026-09" },
      { description: "NETFLIX.COM 10/12", amount: 4490, refMonth: "2026-10" },
      { description: "Mercado", amount: 30000, refMonth: "2026-08" },
      { description: "Mercado", amount: 12000, refMonth: "2026-09" },
      { description: "Mercado", amount: 45000, refMonth: "2026-10" },
      { description: "Academia", amount: 9900, refMonth: "2026-06" },
      { description: "Academia", amount: 9900, refMonth: "2026-07" },
      { description: "Academia", amount: 9900, refMonth: "2026-09" },
      { description: "Spotify", amount: 2190, refMonth: "2026-08" },
      { description: "Spotify", amount: 2190, refMonth: "2026-09" },
      { description: "Spotify", amount: 2190, refMonth: "2026-10" },
    ];
    const d = detectSubscriptions(tx, ["spotify"]);
    expect(d.map((x) => [x.description, x.amount, x.months.length, x.annual])).toEqual([["NETFLIX.COM 10/12", 4490, 3, 53880]]);
  });
});
