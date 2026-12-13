import { describe, expect, it } from "vitest";
import { adventStart, baptism, easter, epiphany, liturgicalDay, mysteriesFor, yearKeys } from "../src/lib/liturgy";

describe("cômputo e datas-base", () => {
  it("Páscoa em anos conhecidos", () => {
    expect(easter(2024)).toBe("2024-03-31");
    expect(easter(2025)).toBe("2025-04-20");
    expect(easter(2026)).toBe("2026-04-05");
    expect(easter(2027)).toBe("2027-03-28");
    expect(easter(2038)).toBe("2038-04-25");
  });
  it("datas móveis de 2026 (Brasil)", () => {
    const k = yearKeys(2026, "brasil");
    expect(k.ashWednesday).toBe("2026-02-18");
    expect(k.pentecost).toBe("2026-05-24");
    expect(k.ascension).toBe("2026-05-17");
    expect(k.christKing).toBe("2026-11-22");
    expect(adventStart(2026)).toBe("2026-11-29");
    expect(adventStart(2025)).toBe("2025-11-30");
  });
  it("Epifania e Batismo: geral e Brasil", () => {
    expect(epiphany(2026, "geral")).toBe("2026-01-06");
    expect(epiphany(2026, "brasil")).toBe("2026-01-04");
    expect(baptism(2026, "brasil")).toBe("2026-01-11");
    expect(epiphany(2029, "brasil")).toBe("2029-01-07");
    expect(baptism(2029, "brasil")).toBe("2029-01-08");
  });
});

describe("dia litúrgico", () => {
  it("2 de novembro de 2026: Finados, na 31ª semana do Tempo Comum, ano A, ano par", () => {
    const d = liturgicalDay("2026-11-02");
    expect(d.celebration.name).toBe("Comemoração de Todos os Fiéis Defuntos");
    expect(d.season).toBe("ordinary");
    expect(d.week).toBe(31);
    expect(d.sundayCycle).toBe("A");
    expect(d.weekdayCycle).toBe("II");
    expect(d.psalterWeek).toBe(3);
  });
  it("solenidade em domingo do Tempo Comum prevalece; festa de santo não", () => {
    expect(liturgicalDay("2026-11-01").celebration.name).toBe("Todos os Santos");
    // 30/nov/2025 (Santo André, festa) cai no 1º Domingo do Advento: prevalece o domingo.
    expect(liturgicalDay("2025-11-30").celebration.name).toBe("1º Domingo do Advento");
  });
  it("festa do Senhor em domingo do Tempo Comum prevalece", () => {
    // 9/nov/2025 foi domingo: Dedicação da Basílica do Latrão.
    expect(liturgicalDay("2025-11-09").celebration.name).toBe("Dedicação da Basílica do Latrão");
  });
  it("memória na Quaresma vira comemoração", () => {
    // 7/mar/2026: sábado da 2ª semana da Quaresma; Perpétua e Felicidade ficam como comemoração.
    const d = liturgicalDay("2026-03-07");
    expect(d.celebration.rank).toBe("weekday");
    expect(d.commemorations.map((c) => c.name)).toContain("Santas Perpétua e Felicidade, mártires");
  });
  it("transferências: Imaculada no domingo do Advento; São José e Anunciação na Semana Santa", () => {
    expect(liturgicalDay("2024-12-08").celebration.name).toBe("2º Domingo do Advento");
    expect(liturgicalDay("2024-12-09").celebration.name).toContain("Imaculada Conceição");
    expect(liturgicalDay("2035-03-17").celebration.name).toContain("São José");
    expect(liturgicalDay("2035-03-19").celebration.name).not.toContain("São José");
    expect(liturgicalDay("2035-04-02").celebration.name).toContain("Anunciação do Senhor");
  });
  it("Tríduo, Páscoa, Pentecostes e cores", () => {
    expect(liturgicalDay("2026-04-03").celebration.name).toBe("Sexta-feira da Paixão do Senhor");
    expect(liturgicalDay("2026-04-03").color).toBe("vermelho");
    expect(liturgicalDay("2026-04-05").celebration.rank).toBe("solemnity");
    expect(liturgicalDay("2026-04-12").celebration.name).toContain("Divina Misericórdia");
    expect(liturgicalDay("2026-05-24").color).toBe("vermelho");
    expect(liturgicalDay("2026-12-13").color).toBe("rosa");
    expect(liturgicalDay("2026-05-17").celebration.name).toBe("Ascensão do Senhor");
    expect(liturgicalDay("2026-05-14", "geral").celebration.name).toBe("Ascensão do Senhor");
  });
  it("Aparecida só no calendário do Brasil", () => {
    expect(liturgicalDay("2026-10-12", "brasil").celebration.name).toContain("Aparecida");
    expect(liturgicalDay("2026-10-12", "geral").celebration.name).not.toContain("Aparecida");
  });
  it("Tempo Comum, 1ª parte, e Sagrada Família", () => {
    expect(liturgicalDay("2026-01-18").celebration.name).toBe("2º Domingo do Tempo Comum");
    expect(liturgicalDay("2026-12-27").celebration.name).toBe("Sagrada Família de Jesus, Maria e José");
  });
  it("mistérios do Rosário por dia da semana", () => {
    expect(mysteriesFor("2026-11-02")).toBe("gozosos");
    expect(mysteriesFor("2026-11-05")).toBe("luminosos");
    expect(mysteriesFor("2026-11-08")).toBe("gloriosos");
  });
});
