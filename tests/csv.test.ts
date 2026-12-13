// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { fileSlug, tableRows, toCsv } from "../src/lib/csv";

describe("CSV", () => {
  it("separador ; com BOM, aspas quando precisa", () => {
    expect(toCsv([["Mês", "Valor"], ["out.", "R$ 1.234,56"], ['a;b', 'diz "oi"']])).toBe('﻿Mês;Valor\r\nout.;R$ 1.234,56\r\n"a;b";"diz ""oi"""');
  });

  it("lê a tabela da tela, cabeçalho incluído", () => {
    document.body.innerHTML = `<table><thead><tr><th>Mês</th><th>Receita</th></tr></thead>
      <tbody><tr><th>Outubro</th><td> R$ 10,00 </td></tr><tr><td></td><td></td></tr><tr><th>Limite</th><td><input value="1.200,00"></td></tr></tbody></table>`;
    expect(tableRows(document.querySelector("table")!)).toEqual([
      ["Mês", "Receita"],
      ["Outubro", "R$ 10,00"],
      ["Limite", "1.200,00"],
    ]);
    expect(fileSlug("Dízimo e esmola · 2026")).toBe("dizimo-e-esmola-2026");
  });
});
