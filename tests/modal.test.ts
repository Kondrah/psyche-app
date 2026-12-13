// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { Modal } from "../src/components/ui/Modal";
import { DayPicker, dayLetters } from "../src/components/ui/DayPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const esc = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));

describe("Modal acessível (P1-04)", () => {
  it("Esc fecha só o diálogo do topo, e o foco volta a quem abriu", async () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const closed: string[] = [];
    const tree = (inner: boolean) =>
      createElement(
        Modal,
        { title: "Fora", onClose: () => closed.push("fora"), children: null },
        createElement("input", { id: "campo" }),
        inner ? createElement(Modal, { title: "Dentro", onClose: () => closed.push("dentro"), children: null }, createElement("button", null, "ok")) : null,
      );
    // Como no app: o segundo diálogo abre depois, por cima do primeiro.
    await act(async () => root.render(tree(false)));
    await act(async () => root.render(tree(true)));
    const dialogs = host.querySelectorAll('[role="dialog"]');
    expect(dialogs).toHaveLength(2);
    expect(dialogs[0].getAttribute("aria-labelledby")).toBeTruthy();
    esc();
    expect(closed).toEqual(["dentro"]);
    await act(async () => root.render(tree(false)));
    esc();
    expect(closed).toEqual(["dentro", "fora"]);
    await act(async () => root.unmount());
    expect(document.activeElement).toBe(opener);
  });
});

describe("DayPicker (P1-05)", () => {
  it("anuncia o nome completo do dia e alterna a máscara", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    let value = "0101010";
    await act(async () => root.render(createElement(DayPicker, { value, onChange: (v: string) => (value = v) })));
    const buttons = [...host.querySelectorAll("button")];
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"]);
    expect(buttons[3].getAttribute("aria-pressed")).toBe("true");
    await act(async () => buttons[4].click());
    expect(value).toBe("0101110");
    expect(dayLetters("1000001")).toBe("D · · · · · S");
    root.unmount();
  });
});
