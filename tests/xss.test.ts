// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { editorExtensions, SAFE_LINK } from "../src/components/editor/extensions";

/**
 * Passe de XSS do editor: conteúdo hostil que pode chegar por Markdown salvo, Markdown colado,
 * HTML colado de uma página web ou texto importado. A interface tem acesso ao SQL e aos comandos
 * do app, então qualquer script executado aqui teria acesso a todos os dados.
 */
const PAYLOADS = [
  `<img src=x onerror="alert(1)">`,
  `<script>alert(1)</script>`,
  `<iframe src="javascript:alert(1)"></iframe>`,
  `<svg onload="alert(1)"></svg>`,
  `<a href="javascript:alert(1)">clique</a>`,
  `<p onclick="alert(1)" style="background:url(javascript:alert(1))">texto</p>`,
  `<details open ontoggle="alert(1)">x</details>`,
];
/**
 * Verifica o DOM gerado (não o texto): nenhum elemento ativo, nenhum atributo on*, nenhum style,
 * e todo href é vazio ou de um esquema permitido. Texto escapado como "&lt;img onerror…&gt;" é
 * inofensivo (são só caracteres na página) e por isso não conta.
 */
function assertInert(html: string) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const all = [...doc.body.querySelectorAll("*")];
  expect(all.filter((el) => /^(SCRIPT|IFRAME|IMG|SVG|OBJECT|EMBED|DETAILS|STYLE|LINK|META|FORM|INPUT)$/i.test(el.tagName)).map((el) => el.tagName)).toEqual([]);
  for (const el of all) {
    for (const a of [...el.attributes]) {
      expect(a.name.startsWith("on"), `${el.tagName} com ${a.name}`).toBe(false);
      expect(a.name, `${el.tagName} com style`).not.toBe("style");
    }
  }
  for (const a of [...doc.body.querySelectorAll("a")]) {
    const href = a.getAttribute("href") ?? "";
    expect(href === "" || SAFE_LINK.test(href), `href perigoso: ${href}`).toBe(true);
  }
}

let editor: Editor | null = null;
afterEach(() => editor?.destroy());

const make = (content: string, contentType: "markdown" | "html") => {
  editor = new Editor({ extensions: editorExtensions(), content, contentType });
  return editor;
};

describe("editor: nada executável sobrevive", () => {
  it.each(PAYLOADS)("HTML colado: %s", (payload) => {
    const e = make("", "html");
    e.commands.insertContent(payload, { contentType: "html" } as never);
    assertInert(e.getHTML());
    // E o Markdown salvo a partir disso também é inerte ao ser aberto de novo.
    assertInert(make(e.getMarkdown(), "markdown").getHTML());
  });

  it.each(PAYLOADS)("Markdown salvo com HTML bruto: %s", (payload) => {
    const e = make(`# Nota\n\n${payload}\n\nfim`, "markdown");
    assertInert(e.getHTML());
  });

  it("links: javascript:, data: e file: ficam sem destino; web, e-mail e internos funcionam", () => {
    const e = make(
      "[a](javascript:alert(1)) [b](data:text/html,x) [c](file:///C:/x) [d](https://exemplo.org) [e](mailto:x@y.org) [f](#/item/0f8fad5b-d9cb-469f-a165-70867728950e)",
      "markdown",
    );
    assertInert(e.getHTML());
    const hrefs = [...new DOMParser().parseFromString(e.getHTML(), "text/html").querySelectorAll("a")].map((a) => a.getAttribute("href")).filter(Boolean);
    expect(hrefs).toEqual(["https://exemplo.org", "mailto:x@y.org", "#/item/0f8fad5b-d9cb-469f-a165-70867728950e"]);
  });

  it("o texto em si continua lá (a defesa não apaga o conteúdo do usuário)", () => {
    const e = make("", "html");
    e.commands.insertContent(`<p onclick="alert(1)">texto importante</p>`, { contentType: "html" } as never);
    expect(e.getText()).toContain("texto importante");
  });
});
