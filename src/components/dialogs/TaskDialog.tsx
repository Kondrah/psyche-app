import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { PRIORITY_LABEL } from "../../config/areas";
import { deleteTask, getTask, setTaskDone, updateTask } from "../../db/repositories/tasks";
import { listProjects } from "../../db/repositories/projects";
import { useQuery } from "../../hooks/useQuery";
import { today } from "../../lib/dates";
import { Recurrence, RECURRENCE_LABEL, RECURRENCES } from "../../lib/recurrence";
import { useFeedback } from "../../state/feedback";
import { Priority, Task } from "../../types/models";
import { TagEditor } from "../page/TagEditor";
import { RelationsPanel } from "../relations/RelationsPanel";
import { Modal } from "../ui/Modal";
import { TaskSteps } from "../tasks/TaskSteps";
import { entriesOfTask, formatDuration } from "../../db/repositories/timeEntries";

const REMIND_OPTIONS: [number, string][] = [
  [0, "Na hora"],
  [10, "10 min antes"],
  [30, "30 min antes"],
  [60, "1 hora antes"],
  [1440, "1 dia antes"],
];

export function TaskDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { fail, confirm, toast } = useFeedback();
  const [task, setTask] = useState<Task | null>(null);
  const [missing, setMissing] = useState(false);
  const { data: projects = [] } = useQuery(() => listProjects(today()), [], ["projects"]);

  useEffect(() => {
    getTask(id)
      .then((t) => (t ? setTask(t) : setMissing(true)))
      .catch(fail);
  }, [id, fail]);

  if (missing)
    return (
      <Modal title="Tarefa" onClose={onClose}>
        <p>Esta tarefa não existe mais.</p>
      </Modal>
    );
  if (!task) return null;

  const save = async () => {
    try {
      await updateTask(task.id, { title: task.title, notes: task.notes, priority: task.priority, dueDate: task.dueDate, dueTime: task.dueTime, recurrence: task.recurrence, projectId: task.projectId, remindMinutesBefore: task.remindMinutesBefore });
      onClose();
    } catch (e) {
      fail(e, "Não foi possível salvar");
    }
  };

  const remove = async () => {
    if (!(await confirm({ title: "Excluir tarefa?", body: `“${task.title}” será excluída definitivamente.`, confirmLabel: "Excluir", danger: true }))) return;
    try {
      await deleteTask(task.id);
      toast("Tarefa excluída.");
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <Modal
      title="Tarefa"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn ghost" onClick={remove}>
            <Trash2 /> Excluir
          </button>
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
        <label>Título</label>
        <input
          className="input"
          value={task.title}
          autoFocus
          onChange={(e) => setTask({ ...task, title: e.target.value })}
          onKeyDown={(e) => e.key === "Enter" && save()}
        />
      </div>
      <div className="field-row">
        <div className="field">
          <label>Data</label>
          <input
            className="input"
            type="date"
            value={task.dueDate ?? ""}
            onChange={(e) =>
              setTask({
                ...task,
                dueDate: e.target.value || null,
                dueTime: e.target.value ? task.dueTime : null,
                recurrence: e.target.value ? task.recurrence : null,
                remindMinutesBefore: e.target.value ? task.remindMinutesBefore : null,
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="task-time">Horário</label>
          <div style={{ display: "flex", gap: 4 }}>
            <input
              id="task-time"
              className="input"
              type="time"
              value={task.dueTime ?? ""}
              disabled={!task.dueDate}
              title={task.dueDate ? "Opcional: organiza o dia em ordem de horário" : "Escolha uma data para definir o horário"}
              onChange={(e) => setTask({ ...task, dueTime: e.target.value || null })}
            />
            {task.dueTime && (
              <button className="btn ghost small" type="button" onClick={() => setTask({ ...task, dueTime: null })}>
                Sem horário
              </button>
            )}
          </div>
        </div>
        <div className="field">
          <label>Prioridade</label>
          <select className="select" value={task.priority} onChange={(e) => setTask({ ...task, priority: Number(e.target.value) as Priority })}>
            {PRIORITY_LABEL.map((l, i) => (
              <option key={i} value={i}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ justifyContent: "flex-end" }}>
          <label className="check" style={{ height: 34 }}>
            <input
              type="checkbox"
              checked={!!task.doneAt}
              onChange={async (e) => {
                await setTaskDone(task.id, e.target.checked).catch(fail);
                setTask({ ...task, doneAt: e.target.checked ? new Date().toISOString() : null });
              }}
            />
            Concluída
          </label>
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="task-repeat">Repetir</label>
          <select
            id="task-repeat"
            className="select"
            value={task.recurrence ?? ""}
            disabled={!task.dueDate}
            title={task.dueDate ? "Ao concluir, a próxima ocorrência é criada" : "Escolha uma data para repetir"}
            onChange={(e) => setTask({ ...task, recurrence: (e.target.value || null) as Recurrence | null })}
          >
            <option value="">Não repete</option>
            {RECURRENCES.map((r) => (
              <option key={r} value={r}>
                {RECURRENCE_LABEL[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="task-remind">Lembrete</label>
          <select
            id="task-remind"
            className="select"
            value={task.remindMinutesBefore ?? ""}
            disabled={!task.dueDate}
            title={task.dueDate ? (task.dueTime ? "Aviso do Windows antes do horário" : "Sem horário, o aviso conta a partir das 9h do dia") : "Escolha uma data para ter lembrete"}
            onChange={(e) => setTask({ ...task, remindMinutesBefore: e.target.value === "" ? null : Number(e.target.value) })}
          >
            <option value="">Sem lembrete</option>
            {REMIND_OPTIONS.map(([m, label]) => (
              <option key={m} value={m}>
                {task.dueTime ? label : m === 0 ? "No dia, às 9h" : `${label} (das 9h)`}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="task-project">Projeto</label>
          <select id="task-project" className="select" value={task.projectId ?? ""} onChange={(e) => setTask({ ...task, projectId: e.target.value || null })}>
            <option value="">Sem projeto</option>
            {projects
              .filter((p) => p.status !== "done" || p.id === task.projectId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
          </select>
        </div>
      </div>
      <TaskSteps taskId={task.id} />
      <TaskTime taskId={task.id} />
      <div className="field">
        <label>Notas</label>
        <textarea className="textarea" value={task.notes} onChange={(e) => setTask({ ...task, notes: e.target.value })} />
      </div>
      <div className="meta" style={{ gridTemplateColumns: "100px 1fr" }}>
        <div className="meta-label">Tags</div>
        <TagEditor entity={{ type: "task", id: task.id }} />
      </div>
      <RelationsPanel entity={{ type: "task", id: task.id }} compact />
    </Modal>
  );
}

/** Tempo de foco registrado na tarefa (cronômetro iniciado nela). */
function TaskTime({ taskId }: { taskId: string }) {
  const { data: entries = [] } = useQuery(() => entriesOfTask(taskId), [taskId], ["tasks"]);
  if (!entries.length) return null;
  const total = entries.reduce((a, e) => a + e.seconds, 0);
  return (
    <p className="muted small" style={{ margin: "4px 0 12px" }}>
      Tempo de foco: <b>{formatDuration(total)}</b> em {entries.length === 1 ? "1 sessão" : `${entries.length} sessões`}
    </p>
  );
}
