import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Moon, Pencil, Plus, X } from "lucide-react";
import { daySummary, examenOf, getExamenPrompts, IGNATIAN_STEPS, saveExamen, setExamenPrompts, summaryLines } from "../../db/repositories/examen";
import { useQuery } from "../../hooks/useQuery";
import { formatLongDate, parseLocalDate, today } from "../../lib/dates";
import { liturgicalDay } from "../../lib/liturgy";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";

/**
 * Exame do dia: o resumo do que aconteceu (contado dos registros) e as perguntas do próprio
 * usuário. Salvo no Diário de Orações, com o dia litúrgico; o foco de amanhã vai para a folha
 * do dia seguinte.
 */
export function ExamenPage() {
  const navigate = useNavigate();
  const { fail, toast } = useFeedback();
  const date = today();
  const lit = liturgicalDay(date);
  const { data: summary } = useQuery(() => daySummary(date), [date], ["tasks", "finance", "study", "prayer", "items"]);
  const { data: prompts = [], reload: reloadPrompts } = useQuery(getExamenPrompts, [], ["settings"]);
  const { data: existing } = useQuery(() => examenOf(date), [date], ["items", "prayer"]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [focus, setFocus] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const lines = summary ? summaryLines(summary) : [];

  useEffect(() => {
    if (editing) setDraft(prompts.length ? prompts : [""]);
  }, [editing, prompts]);

  const savePrompts = async (list: string[]) => {
    await setExamenPrompts(list).catch(fail);
    reloadPrompts();
    setEditing(false);
  };

  const save = async () => {
    try {
      const id = await saveExamen(
        date,
        prompts.map((p) => ({ prompt: p, text: answers[p] ?? "" })),
        focus,
        lines,
      );
      toast(focus.trim() ? "Exame salvo no Diário. O foco de amanhã já está na folha de amanhã." : "Exame salvo no Diário.", "ok");
      navigate(`/item/${id}`);
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };

  return (
    <PageFrame crumbs={[{ label: "Início", to: "/" }, { label: "Exame do dia", icon: <Moon size={15} /> }]}>
      <div className="page">
        <div className="page-body examen">
          <h1 className="page-title" style={{ marginTop: "var(--sp-10)" }}>
            Exame do dia
          </h1>
          <p className="serif-text muted">
            {formatLongDate(parseLocalDate(date))} · <span className="serif-inline">{lit.celebration.rank === "weekday" ? lit.temporal : lit.celebration.name}</span>
          </p>

          {existing && (
            <p className="callout-soft">
              Já há um exame salvo hoje. <Link to={`/item/${existing}`}>Abrir</Link> ou escrever outro abaixo.
            </p>
          )}

          <h2 className="section-sub">O dia</h2>
          {lines.length ? (
            <ul className="examen-summary">
              {lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          ) : (
            <p className="muted serif-text">Nenhum registro hoje. Um dia sem registros não é um dia perdido.</p>
          )}

          <h2 className="section-sub">
            Perguntas
            <span className="grow" />
            {!editing && (
              <button className="btn ghost small" onClick={() => setEditing(true)}>
                <Pencil /> {prompts.length ? "Editar perguntas" : "Escrever perguntas"}
              </button>
            )}
          </h2>

          {editing ? (
            <div className="examen-edit">
              {draft.map((p, i) => (
                <div key={i} className="examen-edit-row">
                  <input className="input" value={p} placeholder="Ex.: Onde encontrei Deus hoje?" onChange={(e) => setDraft(draft.map((x, j) => (j === i ? e.target.value : x)))} />
                  <button className="icon-btn small" title="Tirar" onClick={() => setDraft(draft.filter((_, j) => j !== i))}>
                    <X />
                  </button>
                </div>
              ))}
              <div className="toolbar">
                <button className="btn small ghost" onClick={() => setDraft([...draft, ""])}>
                  <Plus /> Pergunta
                </button>
                <button className="btn small ghost" onClick={() => setDraft(IGNATIAN_STEPS)} title="Exercícios Espirituais, n. 43">
                  Partir dos 5 passos de Santo Inácio
                </button>
                <span className="grow" />
                <button className="btn small ghost" onClick={() => setEditing(false)}>
                  Cancelar
                </button>
                <button className="btn small primary" onClick={() => savePrompts(draft)}>
                  Salvar perguntas
                </button>
              </div>
            </div>
          ) : prompts.length === 0 ? (
            <p className="muted small">
              As perguntas são suas. Escreva as que quiser fazer toda noite; se preferir, comece pelos títulos dos 5 passos do exame de Santo Inácio e adapte.
            </p>
          ) : (
            prompts.map((p) => (
              <div key={p} className="examen-q">
                <label className="serif-title">{p}</label>
                <textarea className="textarea serif-text" value={answers[p] ?? ""} onChange={(e) => setAnswers({ ...answers, [p]: e.target.value })} />
              </div>
            ))
          )}

          <h2 className="section-sub">Foco de amanhã</h2>
          <input className="input serif-text" value={focus} placeholder="A coisa mais importante de amanhã" onChange={(e) => setFocus(e.target.value)} />

          <div className="toolbar" style={{ marginTop: 24 }}>
            <span className="grow" />
            <button className="btn primary" onClick={save}>
              <Moon /> Salvar no Diário
            </button>
          </div>
        </div>
      </div>
    </PageFrame>
  );
}
