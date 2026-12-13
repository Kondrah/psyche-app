import { getAlgorithm } from "../../db/repositories/study";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Eye, Pause, Pencil, Play, Plus, Search, Trash2 } from "lucide-react";
import { cardHistory, createCard, deleteCard, listCards, reviewCard, StudyCard, updateCard } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, relativeDay, today } from "../../lib/dates";
import { Grade, GRADE_LABEL, schedule } from "../../lib/srs";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { Empty } from "../../components/ui/States";
import { Dot, topicOptions, useStudyRefs } from "./shared";

/** Revisão espaçada: sessão de revisão (pergunta → resposta → avaliação) e gestão dos cartões. */
export function ReviewView() {
  const refs = useStudyRefs();
  const { data: alg } = useQuery(getAlgorithm, [], ["settings"]);
  const { fail } = useFeedback();
  const [params, setParams] = useSearchParams();
  const subjectFilter = params.get("materia") ?? "";
  const [queue, setQueue] = useState<StudyCard[] | null>(null);
  const [shown, setShown] = useState(false);
  const [stats, setStats] = useState({ done: 0, ok: 0 });
  const [editing, setEditing] = useState<StudyCard | "new" | null>(null);
  const [text, setText] = useState("");
  const { data: due = [] } = useQuery(() => listCards({ dueOn: today(), subjectId: subjectFilter || undefined }), [subjectFilter], ["study"]);
  const { data: all = [] } = useQuery(() => listCards({ subjectId: subjectFilter || undefined, includeSuspended: true }), [subjectFilter], ["study"]);

  const card = queue?.[0];

  const grade = async (g: Grade) => {
    if (!card || !queue) return;
    try {
      await reviewCard(card.id, g);
      setStats((s) => ({ done: s.done + 1, ok: s.ok + (g > 0 ? 1 : 0) }));
      // "Errei" volta ao fim da fila desta sessão para mais uma tentativa.
      const rest = queue.slice(1);
      setQueue(g === 0 && !rest.some((c) => c.id === card.id) ? [...rest, card] : rest);
      setShown(false);
    } catch (e) {
      fail(e);
    }
  };

  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      if (!shown && (e.key === " " || e.key === "Enter")) {
        e.preventDefault();
        setShown(true);
      } else if (shown && ["1", "2", "3", "4"].includes(e.key)) grade((Number(e.key) - 1) as Grade);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const filtered = useMemo(
    () => (text.trim() ? all.filter((c) => `${c.front} ${c.back}`.toLowerCase().includes(text.trim().toLowerCase())) : all),
    [all, text],
  );

  if (queue) {
    if (!card)
      return (
        <div className="review-done">
          <div className="mc-start-title">Revisão concluída</div>
          <p>
            {stats.done} {stats.done === 1 ? "resposta" : "respostas"} · {stats.ok} {stats.ok === 1 ? "lembrada" : "lembradas"}. As próximas datas foram agendadas conforme suas respostas.
          </p>
          <button className="btn" onClick={() => setQueue(null)}>
            Voltar
          </button>
        </div>
      );
    const preview = ([0, 1, 2, 3] as Grade[]).map((g) => schedule(card, g).interval);
    return (
      <div className="review-card-wrap">
        <div className="review-progress muted small">
          <Dot color={refs.subjectColor(card.subjectId)} /> {refs.subjectName(card.subjectId)}
          {card.topicId && ` · ${refs.topicTitle(card.topicId)}`} · faltam {queue.length}
          <span className="grow" />
          <button className="btn ghost small" onClick={() => setQueue(null)}>
            Interromper
          </button>
        </div>
        <div className="review-card">
          <div className="review-front">{card.front}</div>
          {shown ? (
            <div className="review-back">{card.back || <span className="muted">(sem resposta escrita)</span>}</div>
          ) : (
            <button className="btn" onClick={() => setShown(true)}>
              <Eye /> Mostrar resposta <span className="kbd">Espaço</span>
            </button>
          )}
        </div>
        {shown && (
          <div className="grade-row">
            {([0, 1, 2, 3] as Grade[]).map((g) => (
              <button key={g} className={`btn grade g${g}`} onClick={() => grade(g)}>
                <span>{GRADE_LABEL[g]}</span>
                <small>
                  {preview[g] === 1 ? "amanhã" : `em ${preview[g]} dias`} · {g + 1}
                </small>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="filters">
        <select className="select compact" value={subjectFilter} onChange={(e) => setParams(e.target.value ? { materia: e.target.value } : {}, { replace: true })}>
          <option value="">Todas as matérias</option>
          {refs.subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <span className="grow" />
        <button className="btn ghost small" onClick={() => setEditing("new")} disabled={!refs.subjects.length}>
          <Plus /> Novo cartão
        </button>
        <button
          className="btn small primary"
          disabled={!due.length}
          onClick={() => {
            setStats({ done: 0, ok: 0 });
            setShown(false);
            setQueue(due);
          }}
        >
          <Play /> Revisar {due.length ? `(${due.length})` : ""}
        </button>
      </div>
      {due.length === 0 && all.length > 0 && <div className="callout-soft">Nenhum cartão para hoje. Os próximos aparecem na data agendada.</div>}
      {all.length === 0 ? (
        <Empty title="Nenhum cartão ainda." vignette={{ cover: "estudos" }}>
          <p className="muted small">Cartões de pergunta e resposta, organizados por matéria. A revisão usa repetição espaçada ({alg === "fsrs" ? "FSRS" : "SM-2 simplificado"}).</p>
          {refs.subjects.length > 0 && (
            <button className="btn" style={{ marginTop: 12 }} onClick={() => setEditing("new")}>
              <Plus /> Criar cartão
            </button>
          )}
        </Empty>
      ) : (
        <>
          <label className="search-inline" style={{ marginBottom: 10 }}>
            <Search />
            <input placeholder="Buscar nos cartões" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <table className="ledger">
            <thead>
              <tr>
                <th>Pergunta</th>
                <th>Matéria</th>
                <th>Próxima</th>
                <th className="num">Intervalo</th>
                <th style={{ width: 80 }} />
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id} onClick={() => setEditing(c)} className={c.suspended ? "planned" : ""}>
                  <td>{c.front.length > 90 ? `${c.front.slice(0, 90)}…` : c.front}</td>
                  <td className="muted">
                    <Dot color={refs.subjectColor(c.subjectId)} /> {refs.subjectName(c.subjectId)}
                  </td>
                  <td className="muted">{c.suspended ? "suspenso" : c.dueDate <= today() ? "hoje" : relativeDay(c.dueDate)}</td>
                  <td className="num mono">{c.reps ? `${c.interval} d` : "novo"}</td>
                  <td className="num">
                    <button
                      className="icon-btn small"
                      title={c.suspended ? "Reativar" : "Suspender (sai da revisão)"}
                      onClick={(e) => {
                        e.stopPropagation();
                        updateCard(c.id, { suspended: !c.suspended }).catch(fail);
                      }}
                    >
                      {c.suspended ? <Play /> : <Pause />}
                    </button>
                    <button className="icon-btn small" title="Editar" onClick={(e) => (e.stopPropagation(), setEditing(c))}>
                      <Pencil />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p className="criteria">
        {alg === "fsrs"
          ? "Repetição espaçada (FSRS): cada resposta atualiza a estabilidade e a dificuldade estimadas do cartão, e a próxima revisão cai quando a lembrança tende a enfraquecer. “Errei” encurta o intervalo; “Bom” e “Fácil” o alongam."
          : "Repetição espaçada (SM-2 simplificado): cada resposta ajusta a facilidade do cartão e o intervalo até a próxima revisão. “Errei” traz o cartão de volta amanhã; “Bom” e “Fácil” afastam a próxima revisão."}{" "}
        É uma forma de organizar a retomada do conteúdo, não uma garantia de memorização. O algoritmo se escolhe em Configurações.
      </p>
      {editing && <CardDialog card={editing === "new" ? null : editing} subjectId={subjectFilter || refs.subjects[0]?.id} onClose={() => setEditing(null)} />}
    </>
  );
}

export function CardDialog({ card, subjectId, onClose, onSaved }: { card?: StudyCard | null; subjectId?: string; onClose: () => void; onSaved?: () => void }) {
  const refs = useStudyRefs();
  const { fail, confirm, toast } = useFeedback();
  const [sid, setSid] = useState(card?.subjectId ?? subjectId ?? "");
  const [topicId, setTopicId] = useState<string | null>(card?.topicId ?? null);
  const [front, setFront] = useState(card?.front ?? "");
  const [back, setBack] = useState(card?.back ?? "");
  const { data: history = [] } = useQuery(async () => (card ? cardHistory(card.id) : []), [card?.id], ["study"]);

  const save = async (another = false) => {
    try {
      if (card) await updateCard(card.id, { front, back, topicId });
      else await createCard({ subjectId: sid, topicId, front, back });
      onSaved?.();
      if (another && !card) {
        toast("Cartão criado.", "ok");
        setFront("");
        setBack("");
      } else onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };

  return (
    <Modal
      title={card ? "Cartão" : "Novo cartão"}
      onClose={onClose}
      wide
      footer={
        <>
          {card && (
            <button
              className="btn ghost"
              onClick={async () => {
                if (await confirm({ title: "Excluir cartão?", body: "O histórico de revisões dele também será apagado.", confirmLabel: "Excluir", danger: true })) {
                  await deleteCard(card.id).catch(fail);
                  onClose();
                }
              }}
            >
              <Trash2 /> Excluir
            </button>
          )}
          <span style={{ flex: 1 }} />
          {!card && (
            <button className="btn ghost" onClick={() => save(true)} disabled={!sid}>
              Salvar e criar outro
            </button>
          )}
          <button className="btn primary" onClick={() => save()} disabled={!sid}>
            Salvar
          </button>
        </>
      }
    >
      <div className="field-row">
        <div className="field">
          <label>Matéria</label>
          <select className="select" value={sid} disabled={!!card} onChange={(e) => (setSid(e.target.value), setTopicId(null))}>
            {refs.subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Conteúdo</label>
          <select className="select" value={topicId ?? ""} onChange={(e) => setTopicId(e.target.value || null)}>
            <option value="">Geral</option>
            {topicOptions(refs.topicsOf(sid || null)).map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label>Pergunta ou conceito</label>
        <textarea className="textarea" style={{ minHeight: 70 }} autoFocus value={front} onChange={(e) => setFront(e.target.value)} />
      </div>
      <div className="field">
        <label>Resposta</label>
        <textarea className="textarea" style={{ minHeight: 90 }} value={back} onChange={(e) => setBack(e.target.value)} />
      </div>
      {card && (
        <p className="muted small">
          {card.reps ? `Facilidade ${card.ease.toFixed(2)} · intervalo ${card.interval} d · ${card.lapses} lapsos · próxima ${formatShortDate(card.dueDate)}` : "Ainda não revisado."}
          {history.length > 0 && ` · últimas respostas: ${history.slice(0, 6).map((h) => GRADE_LABEL[h.grade].toLowerCase()).join(", ")}`}
        </p>
      )}
    </Modal>
  );
}
