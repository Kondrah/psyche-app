import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Play, Trash2 } from "lucide-react";
import { PRIORITY_LABEL } from "../../config/areas";
import { deleteSession, getSession, planSession, StudySession, updatePlannedSession, updateSessionNotes } from "../../db/repositories/study";
import { today } from "../../lib/dates";
import { formatMinutes } from "../../lib/timer";
import { useFeedback } from "../../state/feedback";
import { useStudyTimer } from "../../state/studyTimer";
import { Priority } from "../../types/models";
import { Modal } from "../../components/ui/Modal";
import { topicOptions, useStudyRefs } from "./shared";

export interface SessionDefaults {
  subjectId?: string;
  topicId?: string | null;
  date?: string;
}

/** Planejar ou editar uma sessão; sessões realizadas mostram o registro e aceitam observações. */
export function SessionDialog({ id, defaults, onClose }: { id?: string; defaults?: SessionDefaults; onClose: () => void }) {
  const refs = useStudyRefs();
  const { fail, toast, confirm } = useFeedback();
  const timer = useStudyTimer();
  const navigate = useNavigate();
  const [orig, setOrig] = useState<StudySession | null>(null);
  const [subjectId, setSubjectId] = useState(defaults?.subjectId ?? "");
  const [topicId, setTopicId] = useState<string | null>(defaults?.topicId ?? null);
  const [date, setDate] = useState(defaults?.date ?? today());
  const [minutes, setMinutes] = useState("50");
  const [priority, setPriority] = useState<Priority>(0);
  const [goal, setGoal] = useState("");
  const [notes, setNotes] = useState("");
  const [withTask, setWithTask] = useState(true);

  useEffect(() => {
    if (!id) return;
    getSession(id)
      .then((s) => {
        if (!s) return;
        setOrig(s);
        setSubjectId(s.subjectId ?? "");
        setTopicId(s.topicId);
        setDate(s.date);
        setMinutes(s.plannedMinutes ? String(s.plannedMinutes) : "");
        setPriority(s.priority);
        setGoal(s.goal);
        setNotes(s.notes);
      })
      .catch(fail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!subjectId && refs.subjects[0] && !id) setSubjectId(refs.subjects[0].id);
  }, [refs.subjects, subjectId, id]);

  const done = orig?.status === "done";
  const input = { subjectId, topicId, date, plannedMinutes: minutes ? Number(minutes) : null, priority, goal };

  const save = async () => {
    try {
      if (done && orig) await updateSessionNotes(orig.id, notes);
      else if (orig) await updatePlannedSession(orig.id, input);
      else await planSession({ ...input, createTask: withTask });
      toast(orig ? "Sessão atualizada." : withTask ? "Sessão planejada. A tarefa aparece em Hoje e Semana." : "Sessão planejada.", "ok");
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };

  const remove = async () => {
    if (!orig) return;
    const body = orig.taskId && !orig.taskDone ? "A tarefa gerada por esta sessão também será removida." : undefined;
    if (!(await confirm({ title: "Excluir sessão?", body, confirmLabel: "Excluir", danger: true }))) return;
    try {
      await deleteSession(orig.id);
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  const startNow = async () => {
    if (timer.state && !(await confirm({ title: "Substituir a sessão em curso?", body: "O tempo do cronômetro atual será descartado.", confirmLabel: "Substituir", danger: true })))
      return;
    timer.start("pomodoro", { subjectId: subjectId || null, topicId, plannedId: orig?.id ?? null, goal });
    onClose();
    navigate("/estudos/cronometro");
  };

  const topics = topicOptions(refs.topicsOf(subjectId || null));

  return (
    <Modal
      title={done ? "Sessão realizada" : orig ? "Sessão planejada" : "Planejar sessão"}
      onClose={onClose}
      wide
      footer={
        <>
          {orig && (
            <button className="btn ghost" onClick={remove}>
              <Trash2 /> Excluir
            </button>
          )}
          {orig && !done && (
            <button className="btn ghost" onClick={startNow}>
              <Play /> Começar agora
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn primary" onClick={save} disabled={!subjectId}>
            Salvar
          </button>
        </>
      }
    >
      {refs.loaded && refs.subjects.length === 0 ? (
        <p>Crie uma matéria antes de planejar sessões.</p>
      ) : done && orig ? (
        <>
          <p>
            <b>{refs.subjectName(orig.subjectId)}</b>
            {orig.topicId ? ` · ${refs.topicTitle(orig.topicId)}` : ""} · {orig.date.split("-").reverse().join("/")} ·{" "}
            {formatMinutes((orig.durationSeconds ?? 0) / 60)}
            {orig.mode ? ` · ${orig.mode === "pomodoro" ? "Pomodoro" : orig.mode === "countdown" ? "regressivo" : "livre"}` : ""}
          </p>
          {orig.goal && <p className="muted">Objetivo: {orig.goal}</p>}
          <div className="field">
            <label>Observações</label>
            <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </>
      ) : (
        <>
          <div className="field-row">
            <div className="field">
              <label>Matéria</label>
              <select
                className="select"
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setTopicId(null);
                }}
              >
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
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Data</label>
              <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="field">
              <label>Duração estimada (min)</label>
              <input className="input mono" type="number" min={5} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </div>
            <div className="field">
              <label>Prioridade</label>
              <select className="select" value={priority} onChange={(e) => setPriority(Number(e.target.value) as Priority)}>
                {PRIORITY_LABEL.map((l, i) => (
                  <option key={i} value={i}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label>Objetivo da sessão</label>
            <input className="input" value={goal} placeholder="Ex.: resolver os exercícios 1–10" onChange={(e) => setGoal(e.target.value)} />
          </div>
          {!orig && (
            <label className="check">
              <input type="checkbox" checked={withTask} onChange={(e) => setWithTask(e.target.checked)} /> Criar tarefa vinculada em Hoje e Semana
            </label>
          )}
          {orig?.taskId && <p className="muted small">Vinculada a uma tarefa{orig.taskDone ? " (concluída)" : ""}. Mudanças de data e matéria são refletidas nela.</p>}
        </>
      )}
    </Modal>
  );
}
