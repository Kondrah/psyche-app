// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { editorExtensions } from "../src/components/editor/extensions";
import { normalizeLanguage } from "../src/components/editor/CodeBlock";

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

const make = (md: string) => {
  editor = new Editor({ element: document.createElement("div"), extensions: editorExtensions(""), content: md, contentType: "markdown" });
  return editor;
};

describe("blocos de código", () => {
  it("guarda a linguagem e o texto intactos no Markdown", () => {
    const md = "Antes\n\n```python\ndef soma(a, b):\n    return a + b  # <b>não é HTML</b>\n```\n\nDepois";
    const ed = make(md);
    const block = ed.getJSON().content!.find((n) => n.type === "codeBlock")!;
    expect(block.attrs?.language).toBe("python");
    expect(ed.getMarkdown()).toContain("```python\ndef soma(a, b):\n    return a + b  # <b>não é HTML</b>\n```");
  });

  it("colore por sintaxe sem executar nem criar HTML a partir do código", () => {
    const ed = make("```javascript\nconst x = 42; // <img src=x onerror=alert(1)>\n```");
    const html = ed.view.dom.innerHTML;
    expect(html).toMatch(/hljs-keyword/);
    expect(html).toMatch(/hljs-number/);
    expect(ed.view.dom.querySelector("img")).toBeNull();
  });

  it("Enter mantém o recuo e acrescenta um nível depois de ':' ou '{'", () => {
    const ed = make("```python\nif x:\n```");
    // Cursor no fim de "if x:".
    let end = 0;
    ed.state.doc.descendants((n, pos) => {
      if (n.type.name === "codeBlock") end = pos + 1 + n.content.size;
    });
    ed.commands.setTextSelection(end);
    ed.commands.keyboardShortcut("Enter");
    ed.commands.insertContent("y = 1");
    ed.commands.keyboardShortcut("Enter");
    ed.commands.insertContent("z");
    expect(ed.getMarkdown()).toContain("```python\nif x:\n    y = 1\n    z\n```");
    ed.commands.keyboardShortcut("Shift-Tab");
    expect(ed.getMarkdown()).toContain("    y = 1\nz\n```");
  });

  it("apelidos do Markdown viram o nome do seletor", () => {
    expect(normalizeLanguage("JS")).toBe("javascript");
    expect(normalizeLanguage("py")).toBe("python");
    expect(normalizeLanguage("")).toBeNull();
    expect(normalizeLanguage("haskell")).toBe("haskell");
  });
});
