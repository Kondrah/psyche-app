import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { Markdown } from "@tiptap/markdown";
import { codeBlockExtension } from "./CodeBlock";

/** Esquemas aceitos em links. Qualquer outro (javascript:, data:, file:, vbscript:…) é recusado. */
export const SAFE_LINK = /^(https?:|mailto:|#\/item\/)/i;

/**
 * Extensões do editor, num módulo próprio para que os testes usem exatamente a configuração do
 * app. Segurança: o esquema do documento não tem nó de imagem, iframe ou HTML bruto; o que for
 * colado ou vier do Markdown é convertido para esses nós, e atributos como onerror se perdem.
 */
export function editorExtensions(placeholder = "", opts: { codeView?: boolean } = {}) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      // Substituído pelo bloco com linguagem e cores (CodeBlock.tsx).
      codeBlock: false,
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: "https",
        // Links internos (#/item/…), web e e-mail. O resto não vira link.
        isAllowedUri: (url, ctx) => {
          const u = url.trim();
          if (SAFE_LINK.test(u)) return true;
          // Com esquema (javascript:, data:, file:…) e fora da lista: recusado.
          if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return false;
          // Sem esquema (www.site.com): a validação padrão do TipTap decide.
          return ctx.defaultValidate(u);
        },
      },
    }),
    Placeholder.configure({ placeholder }),
    TaskList,
    TaskItem.configure({ nested: true }),
    codeBlockExtension(!!opts.codeView),
    Markdown,
  ];
}
