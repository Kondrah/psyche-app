import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarCheck, Pencil, Plus, X } from "lucide-react";
import { getWeeklyPrompts, saveWeeklyReview, setWeeklyPrompts, weekReview } from "../../db/repositories/weekly";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, today } from "../../lib/dates";
import { formatMoney } from "../../lib/money";
import { formatMinutes } from "../../lib/timer";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";

const STEPS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

/**
 * Revisão semanal guiada (ritual de domingo): seis olhares sobre a semana, contados dos registros,
 * e até três perguntas do próprio usuário. Salva no Diário de Orações.
 */
export function WeeklyReviewPage() {
  const navigate = useNavigate();
  const { fail, toast } = useFeedback();
  const ref = today();
  const { data: w } = useQuery(() => weekReview(ref), [ref], ["tasks", "deadlines", "finance", "study", "prayer", "items", "settings"]);
  const { data: prompts = [], reload } = useQuery(getWeeklyPrompts, [], ["settings"]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);

  useEffect(() => {
    if (editing) setDraft([...prompts, "", "", ""].slice(0, 3));
  }, [editing, prompts]);

  const save = async () => {
    if (!w) return;
    try {
      const id = await saveWeeklyReview(
        w,
        prompts.map((p) => ({ prompt: p, text: answers[p] ?? "" })),
      );
      toast("Revisão da semana salva no Diário.", "ok");
      navigate(`/item/${id}`);
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };

  const step = (n: number, title: string) => (
    <h2 className="section-sub weekly-step">
      <span className="weekly-num">{STEPS[n]}</span> {title}
    </h2>
  );

  return (
    <PageFrame crumbs={[{ label: "Início", to: "/" }, { label: "Revisão da semana", icon: <CalendarCheck size={15} /> }]}>
      <div className="page">
        <div className="page-body examen weekly">
          <h1 className="page-title" style={{ marginTop: "var(--sp-10)" }}>
            Revisão da semana
          </h1>
          {w && (
            <p className="serif-text muted">
              De {formatShortDate(w.from)} a {formatShortDate(w.to)} · um olhar por vez; nada aqui é cobrança.
            </p>
          )}

          {w && (
            <>
              {step(0, "A Triagem")}
              <p className="serif-text">
                {w.inbox ? (
                  <>
                    {w.inbox} {w.inbox === 1 ? "item espera" : "itens esperam"} um destino. <Link to="/triagem">Abrir a Triagem</Link>
                  </>
                ) : (
                  "A caixa de entrada está vazia."
                )}
              </p>

              {step(1, "Prazos da próxima semana")}
              {w.deadlines.length ? (
                <ul className="examen-summary">
                  {w.deadlines.map((d) => (
                    <li key={d.id}>
                      {formatShortDate(d.dueAt.slice(0, 10))} · {d.title}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="serif-text muted">Nenhum prazo nos próximos 7 dias.</p>
              )}

              {step(2, "Orçamento do mês")}
              {w.budget ? (
                <>
                  <p className="serif-text">
                    {formatMoney(w.budget.spent)} gastos de {formatMoney(w.budget.planned)} orçados nas categorias com orçamento.
                  </p>
                  {w.budget.over.length > 0 && (
                    <ul className="examen-summary">
                      {w.budget.over.map((o) => (
                        <li key={o.name}>
                          {o.name}: {formatMoney(o.spent)} de {formatMoney(o.planned)}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p className="serif-text muted">
                  Sem orçamento para este mês. <Link to="/tesouro/orcamento">Definir no Tesouro</Link>
                </p>
              )}

              {step(3, "Estudo")}
              <p className="serif-text">
                {formatMinutes(w.study.minutes)} de estudo nos últimos 7 dias{w.study.goal ? `, para uma meta de ${formatMinutes(w.study.goal)}` : ""}.
              </p>

              {step(4, "Rotina de oração")}
              <p className="serif-text">
                {w.prayer.planned ? `${w.prayer.done} de ${w.prayer.planned} práticas previstas, em ${w.prayer.days} de 7 dias.` : "Nenhuma prática na rotina."}
              </p>

              {step(5, "Intenções")}
              <p className="serif-text">
                {w.intentions.open} em oração · {w.intentions.prayed} {w.intentions.prayed === 1 ? "lembrada" : "lembradas"} nesta semana
                {w.intentions.answered ? ` · ${w.intentions.answered} ${w.intentions.answered === 1 ? "atendida" : "atendidas"}` : ""}. <Link to="/oracoes/intencoes">Abrir</Link>
              </p>

              {step(6, "Projetos")}
              {w.projects.active ? (
                <>
                  <p className="serif-text">
                    {w.projects.active} {w.projects.active === 1 ? "projeto" : "projetos"} em andamento. <Link to="/projetos">Abrir</Link>
                  </p>
                  {(w.projects.stalled.length > 0 || w.projects.overdue.length > 0) && (
                    <ul className="examen-summary">
                      {w.projects.stalled.map((p) => (
                        <li key={p.id}>
                          <Link to={`/projetos/${p.id}`}>{p.title}</Link>: sem próxima ação
                        </li>
                      ))}
                      {w.projects.overdue.map((p) => (
                        <li key={p.id}>
                          <Link to={`/projetos/${p.id}`}>{p.title}</Link>: {p.n === 1 ? "1 tarefa atrasada" : `${p.n} tarefas atrasadas`}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <p className="serif-text muted">
                  Nenhum projeto em andamento. <Link to="/projetos">Criar um</Link>
                </p>
              )}
            </>
          )}

          <h2 className="section-sub weekly-step">
            <span className="weekly-num">{STEPS[7]}</span> As suas perguntas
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
                  <input className="input" value={p} placeholder={`Pergunta ${i + 1}`} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? e.target.value : x)))} />
                  <button className="icon-btn small" title="Limpar" onClick={() => setDraft(draft.map((x, j) => (j === i ? "" : x)))}>
                    <X />
                  </button>
                </div>
              ))}
              <div className="toolbar">
                <span className="grow" />
                <button className="btn small ghost" onClick={() => setEditing(false)}>
                  Cancelar
                </button>
                <button
                  className="btn small primary"
                  onClick={async () => {
                    await setWeeklyPrompts(draft).catch(fail);
                    reload();
                    setEditing(false);
                  }}
                >
                  Salvar perguntas
                </button>
              </div>
            </div>
          ) : prompts.length === 0 ? (
            <p className="muted small">Até três perguntas, escritas por você, que voltam todo domingo.</p>
          ) : (
            prompts.map((p) => (
              <div key={p} className="examen-q">
                <label className="serif-title">{p}</label>
                <textarea className="textarea serif-text" value={answers[p] ?? ""} onChange={(e) => setAnswers({ ...answers, [p]: e.target.value })} />
              </div>
            ))
          )}

          <div className="toolbar" style={{ marginTop: 24 }}>
            <span className="grow" />
            <button className="btn primary" onClick={save} disabled={!w}>
              <Plus /> Salvar no Diário
            </button>
          </div>
        </div>
      </div>
    </PageFrame>
  );
}
