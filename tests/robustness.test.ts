// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { backupCountProblems, shouldBackup } from "../src/services/backup";
import { ErrorBoundary } from "../src/components/ui/ErrorBoundary";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DAY = 86_400_000;

describe("agenda do backup automático (P0-01)", () => {
  it("faz backup depois de 24 h, inclusive com o app aberto há dias", () => {
    const last = Date.UTC(2026, 10, 1, 8);
    expect(shouldBackup(last, last + DAY - 1)).toBe(false);
    expect(shouldBackup(last, last + DAY)).toBe(true);
    expect(shouldBackup(last, last + 20 * DAY)).toBe(true);
  });
  it("nunca feito ou relógio voltou para antes do último: faz", () => {
    expect(shouldBackup(0, Date.now())).toBe(true);
    expect(shouldBackup(Date.now() + DAY, Date.now())).toBe(true);
  });
});

describe("verificação do backup com o banco em uso (P1-09)", () => {
  it("pequenas diferenças de quem continuou escrevendo não são falha", () => {
    expect(backupCountProblems({ items: 100, tasks: 10 }, { items: 101, tasks: 9 })).toEqual([]);
  });
  it("tabela vazia ou ausente na cópia, ou cópia muito menor, é falha", () => {
    expect(backupCountProblems({ items: 0, tasks: 10 }, { items: 50, tasks: 10 })).toEqual(["items: backup 0, banco 50"]);
    expect(backupCountProblems({ tasks: 10 }, { items: 5, tasks: 10 })).toEqual(["items: ausente no backup"]);
    expect(backupCountProblems({ items: 10 }, { items: 100 })).toHaveLength(1);
  });
  it("tabelas vazias no banco não importam", () => {
    expect(backupCountProblems({ items: 0 }, { items: 0 })).toEqual([]);
  });
});

describe("ErrorBoundary (P0-02)", () => {
  it("mostra o aviso no lugar da tela que falhou e se recupera ao trocar de rota", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const Broken = () => {
      throw new Error("tela quebrada");
    };
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(createElement(ErrorBoundary, { resetKey: "/a" }, createElement(Broken))));
    expect(host.textContent).toContain("Esta tela não pôde ser exibida");
    expect(host.textContent).toContain("tela quebrada");
    await act(async () => root.render(createElement(ErrorBoundary, { resetKey: "/b" }, createElement("p", null, "ok"))));
    expect(host.textContent).toBe("ok");
    root.unmount();
    spy.mockRestore();
  });
});
