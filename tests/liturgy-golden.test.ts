import { describe, expect, it } from "vitest";
import { easter, liturgicalDay } from "../src/lib/liturgy";

/**
 * Testes "golden": datas e graus conferidos à mão (só datas e nomes, nenhum texto litúrgico).
 * Fonte das regras: Normas Universais do Ano Litúrgico e Calendário Romano Geral (Tabela de
 * precedência, n. 59–61), e o Calendário Romano Geral para as datas fixas.
 */
const day = (d: string) => liturgicalDay(d, "geral");

describe("memórias de novembro (revisão externa)", () => {
  it("17/11 Santa Isabel da Hungria e 24/11 Santo André Dung-Lac são memórias obrigatórias", () => {
    const a = day("2026-11-17");
    expect(a.celebration.name).toMatch(/Isabel da Hungria/);
    expect(a.celebration.rank).toBe("memorial");
    const b = day("2026-11-24");
    expect(b.celebration.name).toMatch(/André Dung-Lac/);
    expect(b.celebration.rank).toBe("memorial");
  });
});

describe("virada do ano litúrgico no Advento de 2026", () => {
  it("28/11 ainda é Tempo Comum (ano A, par II); 29/11 abre o ano B, ímpar I, Saltério I", () => {
    const sat = day("2026-11-28");
    expect([sat.season, sat.week, sat.sundayCycle, sat.weekdayCycle]).toEqual(["ordinary", 34, "A", "II"]);
    const sun = day("2026-11-29");
    expect([sun.season, sun.week, sun.sundayCycle, sun.weekdayCycle, sun.psalterWeek]).toEqual(["advent", 1, "B", "I", 1]);
    const mon = day("2026-11-30");
    expect(mon.celebration.name).toMatch(/André, apóstolo/);
    expect([mon.season, mon.psalterWeek]).toEqual(["advent", 1]);
  });
});

describe("colisões e transferências", () => {
  it("Anunciação na Semana Santa vai para a segunda-feira depois do 2º Domingo da Páscoa (2024)", () => {
    expect(day("2024-03-25").celebration.name).not.toMatch(/Anunciação/);
    expect(day("2024-04-08").celebration.name).toMatch(/Anunciação/);
  });
  it("Imaculada Conceição num domingo do Advento passa para a segunda-feira (2024)", () => {
    expect(day("2024-12-08").celebration.name).not.toMatch(/Imaculada/);
    expect(day("2024-12-09").celebration.name).toMatch(/Imaculada/);
  });
  it("São José na Semana Santa é antecipado para o sábado anterior (2008)", () => {
    expect(day("2008-03-19").celebration.name).not.toMatch(/São José/);
    expect(day("2008-03-15").celebration.name).toMatch(/São José/);
  });
  it("Sagrado Coração e Natividade de São João Batista no mesmo dia (2022): o Batista vai para a véspera", () => {
    expect(day("2022-06-24").celebration.name).toMatch(/Coração/);
    expect(day("2022-06-23").celebration.name).toMatch(/João Batista/);
  });
  it("memória obrigatória na Quaresma vira comemoração", () => {
    // 07/03/2024: quinta-feira da 3ª semana da Quaresma, Perpétua e Felicidade.
    const d = day("2024-03-07");
    expect(d.season).toBe("lent");
    expect(d.commemorations.map((c) => c.name).join()).toMatch(/Perpétua/);
  });
});

describe("Páscoa em 30 anos (cômputo gregoriano)", () => {
  it("bate com a tabela conhecida 2020–2049", () => {
    const known: Record<number, string> = {
      2020: "04-12", 2021: "04-04", 2022: "04-17", 2023: "04-09", 2024: "03-31", 2025: "04-20", 2026: "04-05", 2027: "03-28",
      2028: "04-16", 2029: "04-01", 2030: "04-21", 2031: "04-13", 2032: "03-28", 2033: "04-17", 2034: "04-09", 2035: "03-25",
      2036: "04-13", 2037: "04-05", 2038: "04-25", 2039: "04-10", 2040: "04-01", 2041: "04-21", 2042: "04-06", 2043: "03-29",
      2044: "04-17", 2045: "04-09", 2046: "03-25", 2047: "04-14", 2048: "04-05", 2049: "04-18",
    };
    for (const [y, md] of Object.entries(known)) expect(easter(Number(y))).toBe(`${y}-${md}`);
  });
});
