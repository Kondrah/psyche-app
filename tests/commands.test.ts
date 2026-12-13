import { describe, expect, it } from "vitest";
import { buildCommands, matchCommands } from "../src/lib/commands";

const cmds = buildCommands({
  places: [
    ["Tesouro · Orçamento", "/tesouro/orcamento", "Tesouro"],
    ["Orações · Rosário", "/oracoes/rosario", "Orações"],
  ],
  notebooks: [{ id: "n1", name: "Filosofia" }],
  subjects: [{ id: "s1", name: "Cálculo I" }],
});

describe("paleta de comandos", () => {
  it("ignora acentos e caixa, com cada palavra como prefixo", () => {
    expect(matchCommands(cmds, "orcam").map((c) => c.id)).toEqual(["go:/tesouro/orcamento"]);
    expect(matchCommands(cmds, "POMO calc").map((c) => c.id)).toEqual(["pomo:s1"]);
    expect(matchCommands(cmds, "nova filo").map((c) => c.id)).toEqual(["note:n1"]);
  });

  it("título que começa pela busca vem antes", () => {
    const r = matchCommands(cmds, "ros").map((c) => c.id);
    expect(r[0]).toBe("rosary");
    expect(r).toContain("go:/oracoes/rosario");
  });

  it("busca vazia devolve tudo; sem casamento, nada", () => {
    expect(matchCommands(cmds, "  ")).toHaveLength(cmds.length);
    expect(matchCommands(cmds, "xyzzy")).toEqual([]);
  });

  it("sinônimos casam sem aparecer no título", () => {
    expect(matchCommands(cmds, "despesa").map((c) => c.id)).toEqual(["expense"]);
  });
});
