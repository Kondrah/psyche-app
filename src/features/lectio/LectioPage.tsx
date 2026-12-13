import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BookOpen } from "lucide-react";
import { lectioPages, saveLectio } from "../../db/repositories/links";
import { getLiturgyNote } from "../../db/repositories/prayer";
import { useQuery } from "../../hooks/useQuery";
import { today } from "../../lib/dates";
import { parseBibleRef } from "../../lib/lectio";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";

const STEPS = [
  { key: "lectio", label: "Lectio", hint: "Leia devagar o texto, mais de uma vez." },
  { key: "meditatio", label: "Meditatio", hint: "Que palavra ou frase chamou a atenção? Por quê?" },
  { key: "oratio", label: "Oratio", hint: "Responda a Deus com as suas palavras." },
  { key: "contemplatio", label: "Contemplatio", hint: "Fique em silêncio, sem escrever." },
  { key: "actio", label: "Actio", hint: "Opcional: um propósito concreto." },
] as const;

/**
 * Lectio divina sobre um texto que o próprio usuário cola (de uma fonte oficial): o app não
 * fornece texto bíblico. A meditação vira uma página no caderno "Lectio divina", com a
 * referência no título; abaixo, a concordância pessoal por livro e capítulo.
 */
export function LectioPage() {
  const navigate = useNavigate();
  const { fail, toast } = useFeedback();
  const date = today();
  const { data: note } = useQuery(() => getLiturgyNote(date), [date], ["prayer"]);
  const { data: pages = [] } = useQuery(lectioPages, [], ["items"]);
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({ reference: "", text: "", meditatio: "", oratio: "", actio: "" });

  // A referência das leituras do dia (se registrada em Orações) vem como sugestão.
  useEffect(() => {
    if (note?.readings && !form.reference) setForm((f) => ({ ...f, reference: note.readings.split("\n")[0].slice(0, 60) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.readings]);

  const concordance = useMemo(() => {
    const books = new Map<string, Map<number, typeof pages>>();
    const loose: typeof pages = [];
    for (const p of pages) {
      const r = parseBibleRef(p.reference);
      if (!r) {
        loose.push(p);
        continue;
      }
      const chapters = books.get(r.book) ?? new Map();
      chapters.set(r.chapter, [...(chapters.get(r.chapter) ?? []), p]);
      books.set(r.book, chapters);
    }
    return { books: [...books.entries()].sort(([a], [b]) => a.localeCompare(b, "pt-BR")), loose };
  }, [pages]);

  const save = async () => {
    try {
      const id = await saveLectio(form, date);
      toast("Lectio salva em Anotações › Lectio divina.", "ok");
      navigate(`/item/${id}`);
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const s = STEPS[step];

  return (
    <PageFrame crumbs={[{ label: "Orações", to: "/oracoes" }, { label: "Lectio divina", icon: <BookOpen size={15} /> }]}>
      <div className="page">
        <div className="page-body lectio">
          <h1 className="page-title" style={{ marginTop: "var(--sp-10)" }}>
            Lectio divina
          </h1>
          <div className="field-row">
            <div className="field" style={{ maxWidth: 260 }}>
              <label>Referência</label>
              <input className="input" value={form.reference} placeholder="Lc 14,15-24" onChange={set("reference")} />
            </div>
          </div>
          <ol className="setup-steps" aria-label="Passos">
            {STEPS.map((x, i) => (
              <li key={x.key} className={i === step ? "on" : i < step ? "done" : ""}>
                <button className="link" onClick={() => setStep(i)}>
                  {x.label}
                </button>
              </li>
            ))}
          </ol>
          <p className="serif-text muted">{s.hint}</p>
          {s.key === "lectio" && (
            <textarea className="textarea serif-text lectio-text" value={form.text} placeholder="Cole aqui o texto, de uma fonte oficial (o app não traz o texto bíblico)." onChange={set("text")} />
          )}
          {s.key !== "lectio" && form.text && <blockquote className="lectio-quote serif-text">{form.text}</blockquote>}
          {(s.key === "meditatio" || s.key === "oratio" || s.key === "actio") && (
            <textarea className="textarea serif-text" style={{ minHeight: 140 }} autoFocus value={form[s.key]} onChange={set(s.key)} />
          )}
          {s.key === "contemplatio" && <p className="lectio-silence serif-text">⁂</p>}
          <div className="toolbar" style={{ marginTop: 16 }}>
            {step > 0 && (
              <button className="btn ghost" onClick={() => setStep(step - 1)}>
                Voltar
              </button>
            )}
            <span className="grow" />
            {step < STEPS.length - 1 ? (
              <button className="btn primary" onClick={() => setStep(step + 1)}>
                {STEPS[step + 1].label}
              </button>
            ) : (
              <button className="btn primary" onClick={save}>
                Salvar em Anotações
              </button>
            )}
          </div>

          <h2 className="section-sub">Concordância pessoal</h2>
          {pages.length === 0 ? (
            <p className="muted small">Cada lectio salva aparece aqui, por livro e capítulo.</p>
          ) : (
            <div className="concordance">
              {concordance.books.map(([book, chapters]) => (
                <div key={book} className="conc-book">
                  <h3 className="serif-title">{book}</h3>
                  {[...chapters.entries()]
                    .sort(([a], [b]) => a - b)
                    .map(([ch, list]) => (
                      <div key={ch} className="conc-ch">
                        <span className="conc-num">{ch}</span>
                        {list.map((p) => (
                          <Link key={p.id} to={`/item/${p.id}`} className="conc-link">
                            {p.title}
                          </Link>
                        ))}
                      </div>
                    ))}
                </div>
              ))}
              {concordance.loose.map((p) => (
                <Link key={p.id} to={`/item/${p.id}`} className="conc-link">
                  {p.title}
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </PageFrame>
  );
}
