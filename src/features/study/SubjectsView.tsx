import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { dueCountBySubject, listSessions, topicProgress } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, today } from "../../lib/dates";
import { Empty } from "../../components/ui/States";
import { useStudy } from "./StudyPage";
import { Dot, useStudyRefs } from "./shared";

/** Estante de matérias: cada uma com progresso, último estudo e revisões pendentes. */
export function SubjectsView() {
  const refs = useStudyRefs();
  const navigate = useNavigate();
  const { newSubject } = useStudy();
  const { data: progress = new Map() } = useQuery(topicProgress, [], ["study"]);
  const { data: due = new Map<string, number>() } = useQuery(() => dueCountBySubject(today()), [], ["study"]);
  const { data: done = [] } = useQuery(() => listSessions({ status: "done" }), [], ["study"]);
  const last = new Map<string, string>();
  for (const s of done) if (s.subjectId && !last.has(s.subjectId)) last.set(s.subjectId, s.date);

  const card = (id: string) => {
    const s = refs.allSubjects.find((x) => x.id === id)!;
    const p = progress.get(s.id);
    return (
      <button key={s.id} className={`subject-card ${s.archivedAt ? "archived" : ""}`} onClick={() => navigate(`/estudos/materia/${s.id}`)}>
        <span className="subject-band" style={{ background: refs.subjectColor(s.id) }} />
        <span className="subject-card-name">{s.name}</span>
        {s.description && <span className="subject-card-desc">{s.description}</span>}
        <span className="subject-card-meta">
          <span>{p ? `${p.done}/${p.total} tópicos` : "sem conteúdos"}</span>
          <span>{last.get(s.id) ? `estudada ${formatShortDate(last.get(s.id)!)}` : "nunca estudada"}</span>
          {due.get(s.id) ? <span>{due.get(s.id)} revisões</span> : null}
        </span>
      </button>
    );
  };

  const archived = refs.allSubjects.filter((s) => s.archivedAt);
  return (
    <>
      <div className="section-sub" style={{ marginTop: 0 }}>
        Matérias
        <span className="grow" />
        <button className="btn ghost small" onClick={newSubject}>
          <Plus /> Nova matéria
        </button>
      </div>
      {refs.loaded && refs.subjects.length === 0 && (
        <Empty title="Nenhuma matéria ainda." vignette={{ cover: "estudos", at: [40, 47] }}>
          <p className="muted small">Uma matéria reúne conteúdos, sessões, cartões e prazos de um mesmo estudo.</p>
          <button className="btn" style={{ marginTop: 12 }} onClick={() => newSubject()}>
            Criar a primeira matéria
          </button>
        </Empty>
      )}
      <div className="subject-grid">{refs.subjects.map((s) => card(s.id))}</div>
      {archived.length > 0 && (
        <>
          <div className="section-sub">
            <Dot color="var(--c-text-3)" /> Arquivadas
          </div>
          <div className="subject-grid">{archived.map((s) => card(s.id))}</div>
        </>
      )}
    </>
  );
}
