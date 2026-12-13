import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import { editorExtensions } from "./extensions";
import {
  Bold,
  Code,
  FileCode2,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link as LinkIcon,
  List,
  ListChecks,
  ListOrdered,
  Quote,
  Strikethrough,
  Unlink,
  Waypoints,
  Flower2,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { EntityPicker } from "../relations/EntityPicker";
import { Modal } from "../ui/Modal";
import { openExternal } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { normalizeUrl } from "../../lib/util";

/**
 * Editor de texto rico que lê e grava Markdown.
 *
 * Por que TipTap (ProseMirror)? Ele mantém um documento estruturado, então listas,
 * títulos e blocos de código se comportam como num processador de texto, e com a
 * extensão Markdown o conteúdo continua salvo como texto portátil no banco.
 *
 * Links internos usam `#/item/<id>`: como o app usa roteamento por hash, o mesmo link
 * funciona no app e é facilmente reescrito na exportação.
 */
const MARKDOWN_HINT = /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```)|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)/;
const RICH_HTML = /<(h[1-6]|ul|ol|li|strong|b|em|i|a|pre|code|blockquote|table)[\s>]/i;

interface Props {
  /** Chave do documento; trocar a chave recarrega o conteúdo. */
  docKey: string;
  initial: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  /** Id da própria página, excluída da lista de links internos. */
  selfId?: string;
  /** Mostra a barra de formatação (o modo de escrita limpa a esconde; atalhos e Markdown continuam). */
  toolbar?: boolean;
  /** Quando existe, a barra ganha "Guardar no Florilégio" para o texto selecionado. */
  onExcerpt?: (text: string) => void;
  /** Modo máquina de escrever: a linha atual fica no meio da tela. */
  typewriter?: boolean;
}

/** Rola o contêiner mais próximo para pôr a linha do cursor no centro (modo máquina de escrever). */
function centerCaret(ed: Editor) {
  const { view } = ed;
  if (!view.hasFocus()) return;
  let el: HTMLElement | null = view.dom.parentElement;
  while (el && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
  if (!el) return;
  const caret = view.coordsAtPos(view.state.selection.head);
  const box = el.getBoundingClientRect();
  const delta = (caret.top + caret.bottom) / 2 - (box.top + box.height / 2);
  if (Math.abs(delta) > 4) el.scrollBy({ top: delta, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

export function MarkdownEditor({ docKey, initial, onChange, selfId, toolbar = true, onExcerpt, typewriter = false, placeholder = "Comece a escrever… use [[ para criar um link para outra página." }: Props) {
  const navigate = useNavigate();
  const { fail, toast } = useFeedback();
  const [linkPicker, setLinkPicker] = useState(false);
  const [linkDraft, setLinkDraft] = useState<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const openPickerRef = useRef(() => setLinkPicker(true));
  const editorRef = useRef<Editor | null>(null);
  const typewriterRef = useRef(typewriter);
  typewriterRef.current = typewriter;

  const editor = useEditor(
    {
      extensions: editorExtensions(placeholder, { codeView: true }),
      content: initial,
      contentType: "markdown",
      editorProps: {
        attributes: { class: "prose", spellcheck: "true" },
        // Texto puro colado que parece Markdown é convertido em blocos formatados.
        handlePaste(_view, event) {
          const data = event.clipboardData;
          if (!data) return false;
          const text = data.getData("text/plain");
          // HTML com formatação real (copiado de uma página web) segue o caminho normal.
          const html = data.getData("text/html");
          if (html && RICH_HTML.test(html)) return false;
          if (!MARKDOWN_HINT.test(text)) return false;
          editorRef.current?.commands.insertContent(text, { contentType: "markdown" });
          return true;
        },
        // Digitar "[[" abre a seleção de página para inserir um link interno.
        handleTextInput(view, from, _to, text) {
          if (text !== "[") return false;
          const before = view.state.doc.textBetween(Math.max(0, from - 1), from);
          if (before !== "[") return false;
          view.dispatch(view.state.tr.delete(from - 1, from));
          openPickerRef.current();
          return true;
        },
      },
      onUpdate: ({ editor }) => onChangeRef.current(editor.getMarkdown()),
      onSelectionUpdate: ({ editor }) => typewriterRef.current && centerCaret(editor),
    },
    [docKey],
  );

  editorRef.current = editor;

  // Clique em links: internos navegam; externos abrem no navegador padrão.
  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    // Links externos exigem Ctrl+clique, para que um clique simples ainda posicione o cursor.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a");
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute("href") ?? "";
      if (href.startsWith("#/")) navigate(href.slice(1));
      else if (e.ctrlKey) openExternal(href).catch((err) => fail(err, "Link não pôde ser aberto"));
    };
    dom.addEventListener("click", onClick);
    return () => dom.removeEventListener("click", onClick);
  }, [editor, navigate, fail]);

  if (!editor) return null;

  const applyLink = (value: string) => {
    setLinkDraft(null);
    if (!value.trim()) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    try {
      const href = normalizeUrl(value)!;
      if (editor.state.selection.empty && !editor.isActive("link"))
        editor.chain().focus().insertContent([{ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }]).run();
      else editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <div className={`editor-wrap ${typewriter ? "typewriter" : ""}`}>
      {toolbar && (
        <Toolbar
          editor={editor}
          onLink={() => setLinkDraft((editor.getAttributes("link").href as string | undefined) ?? "")}
          onInternal={() => setLinkPicker(true)}
          onExcerpt={onExcerpt}
        />
      )}
      {linkDraft !== null && (
        <Modal
          title="Link externo"
          onClose={() => (setLinkDraft(null), editor.commands.focus())}
          footer={
            <>
              <button className="btn ghost" onClick={() => applyLink("")}>
                Remover link
              </button>
              <button className="btn primary" onClick={() => applyLink(linkDraft)}>
                Aplicar
              </button>
            </>
          }
        >
          <input
            className="input"
            autoFocus
            placeholder="https://…"
            value={linkDraft}
            onChange={(e) => setLinkDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && applyLink(linkDraft)}
          />
          <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>
            Ctrl+clique no link abre o endereço no navegador.
          </p>
        </Modal>
      )}
      <EditorContent editor={editor} />
      {linkPicker && (
        <EntityPicker
          title="Link para a página…"
          itemsOnly
          exclude={selfId ? { type: "item", id: selfId } : undefined}
          onClose={() => {
            setLinkPicker(false);
            editor.commands.focus();
          }}
          onPick={(s) => {
            const label = s.title || "Sem título";
            editor
              .chain()
              .focus()
              .insertContent([
                { type: "text", text: label, marks: [{ type: "link", attrs: { href: `#/item/${s.ref.id}` } }] },
                { type: "text", text: " " },
              ])
              .run();
          }}
        />
      )}
    </div>
  );
}

function Toolbar({ editor, onLink, onInternal, onExcerpt }: { editor: Editor; onLink: () => void; onInternal: () => void; onExcerpt?: (text: string) => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      ul: e.isActive("bulletList"),
      ol: e.isActive("orderedList"),
      task: e.isActive("taskList"),
      quote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      link: e.isActive("link"),
    }),
  });
  const c = () => editor.chain().focus();
  const B = ({ on, title, run, children }: { on?: boolean; title: string; run: () => void; children: React.ReactNode }) => (
    <button className={`icon-btn small ${on ? "on" : ""}`} title={title} aria-label={title} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {children}
    </button>
  );
  return (
    <div className="editor-toolbar" role="toolbar" aria-label="Formatação">
      <B on={s.h1} title="Título 1 (Ctrl+Alt+1)" run={() => c().toggleHeading({ level: 1 }).run()}>
        <Heading1 />
      </B>
      <B on={s.h2} title="Título 2 (Ctrl+Alt+2)" run={() => c().toggleHeading({ level: 2 }).run()}>
        <Heading2 />
      </B>
      <B on={s.h3} title="Título 3 (Ctrl+Alt+3)" run={() => c().toggleHeading({ level: 3 }).run()}>
        <Heading3 />
      </B>
      <span className="sep" />
      <B on={s.bold} title="Negrito (Ctrl+B)" run={() => c().toggleBold().run()}>
        <Bold />
      </B>
      <B on={s.italic} title="Itálico (Ctrl+I)" run={() => c().toggleItalic().run()}>
        <Italic />
      </B>
      <B on={s.strike} title="Tachado (Ctrl+Shift+S)" run={() => c().toggleStrike().run()}>
        <Strikethrough />
      </B>
      <B on={s.code} title="Código em linha (Ctrl+E)" run={() => c().toggleCode().run()}>
        <Code />
      </B>
      <span className="sep" />
      <B on={s.ul} title="Lista (Ctrl+Shift+8)" run={() => c().toggleBulletList().run()}>
        <List />
      </B>
      <B on={s.ol} title="Lista numerada (Ctrl+Shift+7)" run={() => c().toggleOrderedList().run()}>
        <ListOrdered />
      </B>
      <B on={s.task} title="Lista de verificação (Ctrl+Shift+9)" run={() => c().toggleTaskList().run()}>
        <ListChecks />
      </B>
      <B on={s.quote} title="Citação (Ctrl+Shift+B)" run={() => c().toggleBlockquote().run()}>
        <Quote />
      </B>
      <B on={s.codeBlock} title="Bloco de código (Ctrl+Alt+C)" run={() => c().toggleCodeBlock().run()}>
        <FileCode2 />
      </B>
      <span className="sep" />
      <B on={s.link} title="Link externo" run={onLink}>
        <LinkIcon />
      </B>
      {s.link && (
        <B title="Remover link" run={() => c().extendMarkRange("link").unsetLink().run()}>
          <Unlink />
        </B>
      )}
      <B title="Link para outra página ([[)" run={onInternal}>
        <Waypoints />
      </B>
      {onExcerpt && (
        <B
          title="Guardar o trecho selecionado no Florilégio"
          run={() => {
            const { from, to } = editor.state.selection;
            onExcerpt(editor.state.doc.textBetween(from, to, "\n"));
          }}
        >
          <Flower2 />
        </B>
      )}
      <span className="hint">Markdown: # título, - lista, ``` código, &gt; citação</span>
    </div>
  );
}
