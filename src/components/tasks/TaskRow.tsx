import { useState } from "react";
import { Link } from "react-router-dom";
import { Bell, Check, ListChecks, Play, CalendarArrowUp, MoreHorizontal, Pencil, Repeat, Target, Trash2, CalendarX2, ArrowRight } from "lucide-react";
import { RECURRENCE_LABEL } from "../../lib/recurrence";
import { PRIORITY_LABEL } from "../../config/areas";
import { deleteTask, moveTask, setTaskDone, updateTask } from "../../db/repositories/tasks";
import { addDays, formatShortDate, relativeDay, today } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { Priority, Task } from "../../types/models";
import { useMenu } from "../ui/Menu";
import { useStudyTimer } from "../../state/studyTimer";
import { useNavigate } from "react-router-dom";

export function TaskCheck({ task }: { task: Task }) {
  const { fail } = useFeedback();
  return (
    <button
      className={`task-check ${task.doneAt ? "done" : ""}`}
      role="checkbox"
      aria-checked={!!task.doneAt}
      aria-label={task.doneAt ? "Marcar como pendente" : "Concluir"}
      onClick={(e) => {
        e.stopPropagation();
        setTaskDone(task.id, !task.doneAt).catch(fail);
      }}
    >
      {task.doneAt && <Check />}
    </button>
  );
}

export function TaskRow({ task, showDate, hideProject }: { task: Task; showDate?: boolean; hideProject?: boolean }) {
  const { fail, confirm } = useFeedback();
  const { openEntity } = useOpener();
  const [openMenu, menu] = useMenu();
  const timer = useStudyTimer();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const t = today();
  const overdue = !task.doneAt && task.dueDate && task.dueDate < t;

  const commit = async () => {
    setEditing(false);
    if (title.trim() && title !== task.title) await updateTask(task.id, { title }).catch(fail);
    else setTitle(task.title);
  };

  const entries = () => [
    { label: "Renomear", icon: Pencil, onSelect: () => setEditing(true) },
    { label: "Editar detalhes", icon: Pencil, onSelect: () => openEntity({ type: "task", id: task.id }) },
    {
      label: "Iniciar foco (Pomodoro)",
      icon: Play,
      hidden: !!task.doneAt || !!timer.state,
      onSelect: () => {
        timer.startTask(task);
        navigate("/estudos/cronometro");
      },
    },
    { label: "Mover para hoje", icon: CalendarArrowUp, hidden: task.dueDate === t, onSelect: () => moveTask(task.id, t).catch(fail) },
    { label: "Mover para amanhã", icon: ArrowRight, onSelect: () => moveTask(task.id, addDays(task.dueDate && task.dueDate > t ? task.dueDate : t, 1)).catch(fail) },
    { label: "Remover data", icon: CalendarX2, hidden: !task.dueDate, onSelect: () => moveTask(task.id, null).catch(fail) },
    "sep" as const,
    ...([3, 2, 1, 0] as Priority[]).map((p) => ({
      label: `Prioridade: ${PRIORITY_LABEL[p]}${task.priority === p ? " ✓" : ""}`,
      onSelect: () => updateTask(task.id, { priority: p }).catch(fail),
    })),
    "sep" as const,
    {
      label: "Excluir",
      icon: Trash2,
      danger: true,
      onSelect: async () => {
        if (await confirm({ title: "Excluir tarefa?", body: `“${task.title}” será excluída.`, confirmLabel: "Excluir", danger: true }))
          deleteTask(task.id).catch(fail);
      },
    },
  ];

  return (
    <div className="task-row" onContextMenu={(e) => openMenu(e, entries())}>
      <TaskCheck task={task} />
      <span className={`prio prio-${task.priority}`} title={`Prioridade ${PRIORITY_LABEL[task.priority].toLowerCase()}`} />
      <div className="task-main">
        {editing ? (
          <input
            className="input bare"
            style={{ padding: 0, height: 22 }}
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") (setTitle(task.title), setEditing(false));
            }}
          />
        ) : (
          <div className={`task-title ${task.doneAt ? "done" : ""}`} onClick={() => openEntity({ type: "task", id: task.id })} style={{ cursor: "pointer" }}>
            {task.dueTime && task.dueDate && (
              <span className="mono" style={{ fontSize: 12, color: "var(--c-text-2)", marginRight: 6 }}>
                {task.dueTime}
              </span>
            )}
            {task.title}
            {task.recurrence && <Repeat size={12} className="task-repeat" aria-label={RECURRENCE_LABEL[task.recurrence]} />}
            {task.remindMinutesBefore != null && !task.doneAt && <Bell size={12} className="task-repeat" aria-label="Com lembrete" />}
            {task.stepsTotal > 0 && (
              <span className={`task-steps ${task.stepsDone === task.stepsTotal ? "all" : ""}`} aria-label={`${task.stepsDone} de ${task.stepsTotal} etapas`}>
                <ListChecks size={12} aria-hidden /> {task.stepsDone}/{task.stepsTotal}
              </span>
            )}
          </div>
        )}
        {(showDate || overdue || task.notes || (task.projectId && !hideProject)) && (
          <div className="task-meta">
            {task.dueDate && (showDate || overdue) && (
              <span className={overdue ? "overdue" : ""}>
                {formatShortDate(task.dueDate)} · {relativeDay(task.dueDate, t)}
              </span>
            )}
            {task.projectId && !hideProject && (
              <Link to={`/projetos/${task.projectId}`} className="task-project" onClick={(e) => e.stopPropagation()}>
                <Target size={11} /> {task.projectTitle}
              </Link>
            )}
            {task.notes && <span>{task.notes.slice(0, 80)}</span>}
          </div>
        )}
      </div>
      <div className="task-actions">
        <button className="icon-btn small" aria-label="Ações da tarefa" onClick={(e) => openMenu(e, entries())}>
          <MoreHorizontal />
        </button>
      </div>
      {menu}
    </div>
  );
}
