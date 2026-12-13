import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { EditorContent, useEditor } from "@tiptap/react";
import { ArrowLeft, Printer } from "lucide-react";
import { editorExtensions } from "../../components/editor/extensions";
import { getNotebook, listPages } from "../../db/repositories/notebooks";
import { useQuery } from "../../hooks/useQuery";
import { formatLongDate } from "../../lib/dates";

/** Uma página renderizada só para leitura (o mesmo esquema seguro do editor). */
function ReadOnly({ markdown }: { markdown: string }) {
  const editor = useEditor({ extensions: editorExtensions(""), content: markdown, contentType: "markdown", editable: false, editorProps: { attributes: { class: "prose" } } }, [markdown]);
  return <EditorContent editor={editor} />;
}

/**
 * Caderno diagramado para impressão: folha de rosto, sumário com fólios e cada página começando
 * numa folha nova. "Imprimir" abre o diálogo do sistema, onde se escolhe "Salvar como PDF".
 */
export function NotebookPrint() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { data: nb } = useQuery(() => getNotebook(id), [id], ["items", "categories"]);
  const { data: pages = [] } = useQuery(() => listPages(id), [id], ["items"]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    document.body.classList.add("printing-book");
    const t = window.setTimeout(() => setReady(true), 400);
    return () => {
      document.body.classList.remove("printing-book");
      window.clearTimeout(t);
    };
  }, []);

  if (!nb) return null;
  return (
    <div className="book-print">
      <div className="book-print-tools no-print">
        <button className="btn ghost small" onClick={() => navigate(-1)}>
          <ArrowLeft /> Voltar
        </button>
        <span className="muted small">Pré-visualização de impressão · {pages.length} páginas</span>
        <span className="grow" />
        <button className="btn primary small" disabled={!ready} onClick={() => window.print()}>
          <Printer /> Imprimir ou salvar em PDF
        </button>
      </div>
      <section className="book-title-page">
        <h1>{nb.name}</h1>
        {nb.description && <p className="book-desc">{nb.description}</p>}
        <p className="book-date">{formatLongDate(new Date())}</p>
      </section>
      {pages.length > 0 && (
        <section className="book-toc">
          <h2>Sumário</h2>
          <ol>
            {pages.map((p) => (
              <li key={p.id}>
                <span>{p.title || "Sem título"}</span>
                <span className="book-dots" />
                <span className="num">{p.folio}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {pages.map((p) => (
        <article key={p.id} className="book-page">
          <h2>{p.title || "Sem título"}</h2>
          <ReadOnly markdown={p.content} />
          <div className="book-folio">{p.folio}</div>
        </article>
      ))}
    </div>
  );
}
