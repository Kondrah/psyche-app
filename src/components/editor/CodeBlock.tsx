import { useState } from "react";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { common, createLowlight } from "lowlight";
import haskell from "highlight.js/lib/languages/haskell";
import x86asm from "highlight.js/lib/languages/x86asm";
import prolog from "highlight.js/lib/languages/prolog";
import latex from "highlight.js/lib/languages/latex";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import { Check, Copy } from "lucide-react";

/**
 * Blocos de código no editor, como no Notion: escolher a linguagem, cores por sintaxe e copiar.
 * Nada é executado: o código é só texto, colorido localmente pelo lowlight (highlight.js).
 * No Markdown salvo continua sendo um bloco ```linguagem comum.
 */
export const lowlight = createLowlight(common);
lowlight.register({ haskell, x86asm, prolog, latex, dockerfile });

/** Linguagens no seletor, com nome legível. A ordem é a do seletor. */
export const CODE_LANGUAGES: [string, string][] = [
  ["python", "Python"],
  ["c", "C"],
  ["cpp", "C++"],
  ["java", "Java"],
  ["javascript", "JavaScript"],
  ["typescript", "TypeScript"],
  ["csharp", "C#"],
  ["go", "Go"],
  ["rust", "Rust"],
  ["kotlin", "Kotlin"],
  ["swift", "Swift"],
  ["php", "PHP"],
  ["ruby", "Ruby"],
  ["r", "R"],
  ["haskell", "Haskell"],
  ["prolog", "Prolog"],
  ["x86asm", "Assembly (x86)"],
  ["sql", "SQL"],
  ["bash", "Bash / Shell"],
  ["xml", "HTML / XML"],
  ["css", "CSS"],
  ["json", "JSON"],
  ["yaml", "YAML"],
  ["markdown", "Markdown"],
  ["latex", "LaTeX"],
  ["dockerfile", "Dockerfile"],
  ["makefile", "Makefile"],
  ["lua", "Lua"],
  ["perl", "Perl"],
  ["diff", "Diff"],
];

/** Apelidos comuns do Markdown (```js, ```py, ```sh…) para o nome da lista. */
const ALIAS: Record<string, string> = { js: "javascript", ts: "typescript", py: "python", sh: "bash", shell: "bash", html: "xml", "c++": "cpp", cs: "csharp", asm: "x86asm", yml: "yaml", md: "markdown", tex: "latex" };
export const normalizeLanguage = (lang: string | null | undefined): string | null => {
  const l = (lang ?? "").trim().toLowerCase();
  if (!l) return null;
  return ALIAS[l] ?? l;
};

const INDENT = "    ";

function CodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const [copied, setCopied] = useState(false);
  const raw = node.attrs.language as string | null;
  const lang = normalizeLanguage(raw) ?? "";
  const known = CODE_LANGUAGES.some(([k]) => k === lang);

  const copy = () => {
    navigator.clipboard.writeText(node.textContent).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      },
      () => undefined,
    );
  };

  return (
    <NodeViewWrapper className="code-block">
      <div className="code-block-bar" contentEditable={false}>
        {editor.isEditable ? (
          <select
            className="code-lang"
            value={lang}
            onChange={(e) => updateAttributes({ language: e.target.value || null })}
            aria-label="Linguagem do código"
            title="Linguagem (só muda as cores; nada é executado)"
          >
            <option value="">Texto simples</option>
            {!known && lang && <option value={lang}>{lang}</option>}
            {CODE_LANGUAGES.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        ) : (
          <span className="code-lang static">{CODE_LANGUAGES.find(([k]) => k === lang)?.[1] ?? (lang || "Texto")}</span>
        )}
        <span className="grow" />
        <button type="button" className="code-copy" onClick={copy} title="Copiar o código">
          {copied ? <Check /> : <Copy />} {copied ? "Copiado" : "Copiar"}
        </button>
      </div>
      <pre spellCheck={false}>
        <NodeViewContent<"code"> as="code" className={lang ? `hljs language-${lang}` : "hljs"} />
      </pre>
    </NodeViewWrapper>
  );
}

/** Texto da linha do cursor até ele, dentro do bloco de código. */
const lineBefore = (text: string, offset: number) => text.slice(text.lastIndexOf("\n", offset - 1) + 1, offset);

/**
 * Extensão do bloco de código. `withView` liga a barra (linguagem e copiar); sem ela (testes,
 * impressão) o bloco continua colorido e com os mesmos atalhos.
 */
export function codeBlockExtension(withView: boolean) {
  return CodeBlockLowlight.extend({
    addNodeView() {
      return withView ? ReactNodeViewRenderer(CodeBlockView) : null;
    },
    addKeyboardShortcuts() {
      const inCode = () => this.editor.isActive("codeBlock");
      return {
        ...this.parent?.(),
        // Tab indenta (em vez de sair do editor); Shift+Tab tira um nível da linha.
        Tab: () => (inCode() ? this.editor.commands.insertContent(INDENT) : false),
        "Shift-Tab": () => {
          if (!inCode()) return false;
          const { $from } = this.editor.state.selection;
          const text = $from.parent.textContent;
          const lineStart = text.lastIndexOf("\n", $from.parentOffset - 1) + 1;
          const spaces = /^ {1,4}/.exec(text.slice(lineStart))?.[0].length ?? 0;
          if (!spaces) return true;
          const pos = $from.start() + lineStart;
          return this.editor.chain().deleteRange({ from: pos, to: pos + spaces }).run();
        },
        // Enter mantém o recuo da linha; sem recuo, segue o padrão (três Enter saem do bloco).
        Enter: () => {
          if (!inCode() || !this.editor.state.selection.empty) return this.parent?.().Enter?.({ editor: this.editor }) ?? false;
          const { $from } = this.editor.state.selection;
          const before = lineBefore($from.parent.textContent, $from.parentOffset);
          let indent = /^[ \t]*/.exec(before)![0];
          if (/[:{[(]\s*$/.test(before)) indent += INDENT;
          if (!indent) return this.parent?.().Enter?.({ editor: this.editor }) ?? false;
          return this.editor.commands.insertContent(`\n${indent}`);
        },
      };
    },
  }).configure({ lowlight, defaultLanguage: null, enableTabIndentation: false });
}
