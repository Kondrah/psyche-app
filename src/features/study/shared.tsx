import { useState } from "react";
import { createSubject, listSubjects, listTopics, Subject, SUBJECT_COLORS, Topic, updateSubject } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";

export function useStudyRefs() {
  const subjectsQ = useQuery(() => listSubjects(true), [], ["study"]);
  const topicsQ = useQuery(() => listTopics(), [], ["study"]);
  const all = subjectsQ.data ?? [];
  const topics = topicsQ.data ?? [];
  return {
    subjects: all.filter((s) => !s.archivedAt),
    allSubjects: all,
    topics,
    subjectName: (id: string | null) => (id ? (all.find((s) => s.id === id)?.name ?? "—") : "Sem matéria"),
    subjectColor: (id: string | null) => SUBJECT_COLORS[all.find((s) => s.id === id)?.color ?? "stone"] ?? SUBJECT_COLORS.stone,
    topicTitle: (id: string | null) => (id ? (topics.find((t) => t.id === id)?.title ?? null) : null),
    topicsOf: (subjectId: string | null) => topics.filter((t) => t.subjectId === subjectId),
    loaded: !!subjectsQ.data && !!topicsQ.data,
  };
}

export const Dot = ({ color }: { color: string }) => <span className="subject-dot" style={{ background: color }} aria-hidden />;

/** Tópicos em ordem de árvore, com recuo, para selects. */
export function topicOptions(topics: Topic[]): { id: string; label: string }[] {
  const out: { id: string; label: string }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const t of topics.filter((x) => x.parentId === parent).sort((a, b) => a.position - b.position)) {
      out.push({ id: t.id, label: `${"  ".repeat(depth)}${depth ? "· " : ""}${t.title}${t.status === "done" ? " ✓" : ""}` });
      walk(t.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function SubjectDialog({ subject, onClose, onCreated }: { subject: Subject | null; onClose: () => void; onCreated?: (id: string) => void }) {
  const { fail, toast } = useFeedback();
  const [name, setName] = useState(subject?.name ?? "");
  const [description, setDescription] = useState(subject?.description ?? "");
  const [color, setColor] = useState(subject?.color ?? "ochre");
  const [goal, setGoal] = useState<string>(subject?.weeklyGoalMinutes ? String(subject.weeklyGoalMinutes / 60) : "");
  const save = async () => {
    try {
      const weeklyGoalMinutes = goal.trim() ? Math.round(Number(goal.replace(",", ".")) * 60) : null;
      if (subject) await updateSubject(subject.id, { name, description, color, weeklyGoalMinutes });
      else {
        // Atenção: `onCreated?.(await createSubject(...))` pularia a criação quando não há callback.
        const id = await createSubject({ name, description, color, weeklyGoalMinutes });
        onCreated?.(id);
      }
      toast(subject ? "Matéria atualizada." : "Matéria criada.", "ok");
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };
  return (
    <Modal
      title={subject ? "Editar matéria" : "Nova matéria"}
      onClose={onClose}
      footer={
        <>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save}>
            Salvar
          </button>
        </>
      }
    >
      <div className="field">
        <label>Nome</label>
        <input className="input" autoFocus value={name} placeholder="Ex.: Lógica aristotélica" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      </div>
      <div className="field">
        <label>Descrição</label>
        <textarea className="textarea" style={{ minHeight: 60 }} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="field-row">
        <div className="field">
          <label>Identificação</label>
          <div className="swatches">
            {Object.entries(SUBJECT_COLORS).map(([k, c]) => (
              <button key={k} className={`swatch ${color === k ? "on" : ""}`} style={{ background: c }} onClick={() => setColor(k)} aria-label={k} />
            ))}
          </div>
        </div>
        <div className="field">
          <label>Meta semanal (horas, opcional)</label>
          <input className="input mono" inputMode="decimal" value={goal} placeholder="—" onChange={(e) => setGoal(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}
