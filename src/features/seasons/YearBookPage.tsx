import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { EditorContent, useEditor } from "@tiptap/react";
import { ArrowLeft, Printer } from "lucide-react";
import { editorExtensions } from "../../components/editor/extensions";
import { yearBook } from "../../db/repositories/yearbook";
import { getRegion } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate } from "../../lib/dates";
import { cycles } from "../../lib/liturgy";
import { formatMoney } from "../../lib/money";
import { PERIOD_LABEL } from "../../lib/seasons";
import { formatMinutes } from "../../lib/timer";
import { toRoman } from "../../lib/roman";

function ReadOnly({ markdown }: { markdown: string }) {
  const editor = useEditor({ extensions: editorExtensions(""), content: markdown, contentType: "markdown", editable: false, editorProps: { attributes: { class: "prose" } } }, [markdown]);
  return <EditorContent editor={editor} />;
}

const longDate = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });

/**
 * Livro do Ano Litúrgico: um volume diagramado (mesmo CSS de impressão dos cadernos) com o ano
 * contado pelos registros. As páginas do Diário entram só se marcadas aqui.
 */
export function YearBookPage() {
  const { year: y = "" } = useParams();
  const year = Number(y);
  const navigate = useNavigate();
  const { data: book } = useQuery(async () => yearBook(year, await getRegion()), [year], ["items", "prayer", "study", "finance", "knowledge"]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());

  useEffect(() => {
    document.body.classList.add("printing-book");
    return () => document.body.classList.remove("printing-book");
  }, []);

  if (!book) return null;
  const sunday = cycles(book.from).sunday;
  const done = book.purposes.flatMap((p) => p.items.filter((i) => i.done || (i.target != null && i.progress >= i.target)).map((i) => ({ ...i, period: p.period })));
  const diary = book.journal.filter((j) => chosen.has(j.id));
  let chapter = 0;
  const ch = (title: string) => (
    <h2>
      <span className="book-chapter">{toRoman(++chapter).toUpperCase()}</span> {title}
    </h2>
  );

  return (
    <div className="book-print">
      <div className="book-print-tools no-print">
        <button className="btn ghost small" onClick={() => navigate(-1)}>
          <ArrowLeft /> Voltar
        </button>
        <span className="muted small">Pré-visualização do volume</span>
        <span className="grow" />
        <button className="btn primary small" onClick={() => window.print()}>
          <Printer /> Imprimir ou salvar em PDF
        </button>
      </div>

      {book.journal.length > 0 && (
        <details className="book-choose no-print">
          <summary>Páginas do Diário neste volume ({chosen.size} de {book.journal.length})</summary>
          {book.journal.map((j) => (
            <label key={j.id} className="book-choose-row">
              <input
                type="checkbox"
                checked={chosen.has(j.id)}
                onChange={(e) => setChosen((s) => (e.target.checked ? new Set([...s, j.id]) : new Set([...s].filter((x) => x !== j.id))))}
              />
              {j.title || "Sem título"} <span className="muted small">· {formatShortDate(j.createdAt.slice(0, 10))}</span>
            </label>
          ))}
        </details>
      )}

      <section className="book-title-page">
        <p className="book-date">Livro do Ano Litúrgico</p>
        <h1>
          {year - 1}–{year}
        </h1>
        <p className="book-desc">
          Ano {sunday} · do 1º Domingo do Advento ({formatShortDate(book.from)}) a {formatShortDate(book.to)}
        </p>
      </section>

      <article className="book-page">
        {ch("O ano por tempos")}
        <table className="book-table">
          <thead>
            <tr>
              <th>Tempo</th>
              <th>Estudo</th>
              <th>Dias com oração</th>
              <th>Páginas</th>
              <th>Gastos</th>
            </tr>
          </thead>
          <tbody>
            {book.seasons.map((s) => (
              <tr key={s.key}>
                <td>{PERIOD_LABEL[s.key]}</td>
                <td className="num">{s.studyMinutes ? formatMinutes(s.studyMinutes) : "—"}</td>
                <td className="num">
                  {s.prayerDays} de {s.days}
                </td>
                <td className="num">{s.pagesWritten || "—"}</td>
                <td className="num">{s.spent ? formatMoney(s.spent) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="book-note">Números contados dos registros do ano; tempos em branco são tempos sem registro.</p>
      </article>

      <article className="book-page">
        {ch("Propósitos cumpridos")}
        {done.length === 0 ? (
          <p className="book-note">Nenhum propósito marcado como cumprido neste ano.</p>
        ) : (
          <ul>
            {done.map((d) => (
              <li key={d.id}>
                {d.text} <span className="book-note">· {PERIOD_LABEL[d.period]}</span>
              </li>
            ))}
          </ul>
        )}
        {book.purposes
          .filter((p) => p.review)
          .map((p) => (
            <div key={p.period}>
              <h3>{PERIOD_LABEL[p.period]}: revisão</h3>
              <p className="book-quote">{p.review}</p>
            </div>
          ))}
      </article>

      <article className="book-page">
        {ch("Leituras concluídas")}
        {book.readings.length === 0 ? (
          <p className="book-note">Nenhuma leitura concluída neste ano.</p>
        ) : (
          <ol>
            {book.readings.map((r, i) => (
              <li key={i}>
                <i>{r.title}</i>
                {r.author && `, ${r.author}`} <span className="book-note">· {formatShortDate(r.finishedOn)}</span>
              </li>
            ))}
          </ol>
        )}
      </article>

      {book.florilegium.length > 0 && (
        <article className="book-page">
          {ch("Florilégio")}
          {book.florilegium.map((x) => (
            <figure key={x.key} className="book-flori">
              <blockquote>{x.text}</blockquote>
              <figcaption>{x.source}</figcaption>
            </figure>
          ))}
        </article>
      )}

      {diary.length > 0 && (
        <>
          <article className="book-page">{ch("Do Diário")}</article>
          {diary.map((j) => (
            <article key={j.id} className="book-page">
              <h3>{j.title || "Sem título"}</h3>
              <p className="book-note">{longDate(j.createdAt)}</p>
              <ReadOnly markdown={j.content} />
            </article>
          ))}
        </>
      )}
    </div>
  );
}
