import { Repeat } from "lucide-react";
import { RECURRENCE_LABEL } from "../../lib/recurrence";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Hourglass, Plus } from "lucide-react";
import { areaByKey } from "../../config/areas";
import { deadlinesBetween } from "../../db/repositories/deadlines";
import { AGENDA_LABEL, AGENDA_SOURCES, AgendaSource, agendaBetween } from "../../db/repositories/agenda";
import { getSetting, setSetting } from "../../db/repositories/settings";
import { AGENDA_TOPICS, AgendaCard, AgendaIcon } from "../../components/agenda/Agenda";
import { createTask, moveTask, overdueTasks, tasksBetween, undatedTasks } from "../../db/repositories/tasks";
import { useQuery } from "../../hooks/useQuery";
import { addDays, formatShortDate, formatWeekday, parseLocalDate, startOfWeek, today, weekDays } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { Deadline, Task } from "../../types/models";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { Empty } from "../../components/ui/States";
import { dayOrder } from "../../lib/dayOrder";
import { TaskCheck, TaskRow } from "../../components/tasks/TaskRow";
import { TaskComposer } from "../../components/tasks/TaskComposer";

const DRAG_TYPE = "application/x-psyche-task";

export function WeekPage() {
  const area = areaByKey("semana")!;
  const { fail } = useFeedback();
  const [start, setStart] = useState(() => startOfWeek(today()));
  const [compact, setCompact] = useState(false);
  const days = weekDays(start);
  const end = days[6];
  const t = today();

  const { data: tasks = [] } = useQuery(() => tasksBetween(start, end), [start], ["tasks"]);
  const { data: deadlines = [] } = useQuery(() => deadlinesBetween(`${start}T00:00`, `${addDays(end, 1)}T00:00`), [start], ["deadlines"]);
  const { data: backlog = [] } = useQuery(() => undatedTasks(), [], ["tasks"]);
  const { data: overdue = [] } = useQuery(() => overdueTasks(start < t ? start : t), [start, t], ["tasks"]);
  const [sources, setSources] = useState<AgendaSource[]>(AGENDA_SOURCES);
  useEffect(() => {
    getSetting<AgendaSource[]>("week.agendaSources", AGENDA_SOURCES).then((v) => setSources(v.filter((x) => AGENDA_SOURCES.includes(x))), () => undefined);
  }, []);
  const toggleSource = (src: AgendaSource) => {
    const next = sources.includes(src) ? sources.filter((x) => x !== src) : [...sources, src];
    setSources(next);
    setSetting("week.agendaSources", next).catch(() => undefined);
  };
  const { data: agenda = [] } = useQuery(
    async () => (sources.length ? agendaBetween(start, end, { ref: t, sources }) : []),
    [start, t, sources.join()],
    [...AGENDA_TOPICS],
  );

  // Em janelas estreitas a grade rola na horizontal: começa mostrando o dia de hoje.
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const grid = gridRef.current;
    const col = grid?.querySelector<HTMLElement>(".week-col.today");
    if (grid && col && grid.scrollWidth > grid.clientWidth) grid.scrollLeft = Math.max(0, col.offsetLeft - grid.clientWidth + col.offsetWidth);
  }, [start]);

  const onDrop = (date: string | null) => (e: React.DragEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).classList.remove("drop");
    const id = e.dataTransfer.getData(DRAG_TYPE);
    if (id) moveTask(id, date).catch(fail);
  };
  const dropProps = (date: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes(DRAG_TYPE)) {
        e.preventDefault();
        (e.currentTarget as HTMLElement).classList.add("drop");
      }
    },
    onDragLeave: (e: React.DragEvent) => (e.currentTarget as HTMLElement).classList.remove("drop"),
    onDrop: onDrop(date),
  });

  const label = `${parseLocalDate(start).toLocaleDateString("pt-BR", { day: "numeric", month: "long" })} – ${parseLocalDate(end).toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  })}`;

  return (
    <PageFrame crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} /> }]}>
      <div className="page">
        <AreaHeader area={area} strip wide>
          <div className="toolbar" style={{ marginBottom: 14 }}>
            <button className="icon-btn" aria-label="Semana anterior" onClick={() => setStart(addDays(start, -7))}>
              <ChevronLeft />
            </button>
            <button className="icon-btn" aria-label="Próxima semana" onClick={() => setStart(addDays(start, 7))}>
              <ChevronRight />
            </button>
            <span style={{ fontWeight: 600, marginLeft: 6 }}>{label}</span>
            {start !== startOfWeek(t) && (
              <button className="btn ghost small" onClick={() => setStart(startOfWeek(t))}>
                Esta semana
              </button>
            )}
            <span className="grow" />
            <div className="agenda-filters" role="group" aria-label="Mostrar na semana">
              {AGENDA_SOURCES.map((src) => (
                <button
                  key={src}
                  className={`agenda-chip ${sources.includes(src) ? "on" : ""}`}
                  aria-pressed={sources.includes(src)}
                  title={`${sources.includes(src) ? "Ocultar" : "Mostrar"} ${AGENDA_LABEL[src]}`}
                  onClick={() => toggleSource(src)}
                >
                  <AgendaIcon source={src} size={12} /> {AGENDA_LABEL[src]}
                </button>
              ))}
            </div>
            <div className="seg">
              <button className={!compact ? "on" : ""} onClick={() => setCompact(false)}>
                Detalhada
              </button>
              <button className={compact ? "on" : ""} onClick={() => setCompact(true)}>
                Compacta
              </button>
            </div>
          </div>
        </AreaHeader>
        <div className="page-body wide">
          <div ref={gridRef} className={`week ${compact ? "compact" : ""}`}>
            {days.map((d) => {
              const dayTasks = tasks.filter((x) => x.dueDate === d);
              const dayDeadlines = deadlines.filter((x) => x.dueAt.startsWith(d));
              const dayAgenda = agenda.filter((x) => x.date === d);
              return (
                <div key={d} className={`week-col ${d === t ? "today" : ""}`} {...dropProps(d)}>
                  <div className="week-col-head">
                    <span className="d">{parseLocalDate(d).getDate()}</span>
                    <span className="w">{formatWeekday(d, compact ? "short" : "long")}</span>
                    <span className="n">{dayTasks.length ? `${dayTasks.filter((x) => x.doneAt).length}/${dayTasks.length}` : ""}</span>
                  </div>
                  <div className="week-col-body">
                    {dayOrder(dayDeadlines, dayAgenda, dayTasks).map((x) =>
                      x.kind === "deadline" ? (
                        <WeekDeadline key={x.d.id} d={x.d} />
                      ) : x.kind === "agenda" ? (
                        <AgendaCard key={x.e.key} e={x.e} compact={compact} />
                      ) : (
                        <WeekTask key={x.task.id} task={x.task} compact={compact} />
                      ),
                    )}
                    <DayAdd date={d} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="week-side" style={{ marginTop: 32 }}>
            <section>
              <div className="section-sub" style={{ marginTop: 0, color: overdue.length ? "var(--c-danger)" : undefined }}>
                Atrasadas
              </div>
              {overdue.length === 0 && <Empty inline>Nenhuma tarefa atrasada.</Empty>}
              {overdue.map((task) => (
                <TaskRow key={task.id} task={task} showDate />
              ))}
            </section>
            <section {...dropProps(null)} style={{ borderRadius: 6, padding: 4, margin: -4 }}>
              <div className="section-sub" style={{ marginTop: 0 }}>
                Sem data · planejar depois
              </div>
              {backlog.length === 0 && <Empty inline>Arraste tarefas para cá para tirá-las da agenda.</Empty>}
              {backlog.map((task) => (
                <div key={task.id} draggable onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, task.id)}>
                  <TaskRow task={task} />
                </div>
              ))}
              <TaskComposer date={null} allowDate placeholder="Nova tarefa (com ou sem data)…" />
            </section>
          </div>
        </div>
      </div>
    </PageFrame>
  );
}

function WeekTask({ task, compact }: { task: Task; compact: boolean }) {
  const { openEntity } = useOpener();
  const { fail } = useFeedback();
  const [dragging, setDragging] = useState(false);
  return (
    <div
      className={`week-card ${dragging ? "task-row dragging" : ""}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_TYPE, task.id);
        e.dataTransfer.effectAllowed = "move";
        setDragging(true);
      }}
      onDragEnd={() => setDragging(false)}
      onClick={() => openEntity({ type: "task", id: task.id })}
      // Alternativa de teclado ao arrastar: Alt+← / Alt+→ muda o dia; Enter abre.
      tabIndex={0}
      role="button"
      aria-label={`${task.dueTime ? `${task.dueTime}, ` : ""}${task.title}. Alt+seta para mudar de dia, Enter para abrir ou definir horário`}
      onKeyDown={(e) => {
        if (e.key === "Enter") openEntity({ type: "task", id: task.id });
        else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight") && task.dueDate) {
          e.preventDefault();
          const to = addDays(task.dueDate, e.key === "ArrowLeft" ? -1 : 1);
          moveTask(task.id, to).then(() => {
            // Mantém o foco no cartão, agora na outra coluna.
            requestAnimationFrame(() => (document.querySelector(`[data-task="${task.id}"]`) as HTMLElement | null)?.focus());
          }, fail);
        }
      }}
      data-task={task.id}
      title="Clique para editar ou definir horário · arraste para outro dia (ou Alt+← / Alt+→)"
    >
      <TaskCheck task={task} />
      <div className="wt-wrap" style={{ flex: 1, minWidth: 0 }}>
        <div className={`wt ${task.doneAt ? "done" : ""}`} lang="pt-BR">
          {task.recurrence && <Repeat size={11} className="task-repeat" aria-label={RECURRENCE_LABEL[task.recurrence]} />}
          {task.dueTime && (
            <span className="mono" style={{ fontSize: 11, color: "var(--c-text-2)" }}>
              {task.dueTime}
            </span>
          )}
          {task.dueTime && " "}
          {task.title}
        </div>
        {!compact && task.notes && <div className="notes">{task.notes.slice(0, 90)}</div>}
      </div>
      {!compact && task.priority > 0 && <span className={`prio prio-${task.priority}`} style={{ marginTop: 6 }} />}
    </div>
  );
}

function WeekDeadline({ d }: { d: Deadline }) {
  const { openEntity } = useOpener();
  return (
    <div
      className="week-card deadline"
      role="button"
      tabIndex={0}
      aria-label={`Prazo às ${d.dueAt.slice(11, 16)}: ${d.title}`}
      onClick={() => openEntity({ type: "deadline", id: d.id })}
      onKeyDown={(e) => e.key === "Enter" && openEntity({ type: "deadline", id: d.id })}
      title="Prazo"
    >
      <Hourglass size={13} style={{ marginTop: 2, color: "var(--c-accent)", flexShrink: 0 }} />
      <div className={`wt ${d.doneAt ? "done" : ""}`}>
        <span className="mono" style={{ fontSize: 11, color: "var(--c-text-2)" }}>
          {d.dueAt.slice(11, 16)}
        </span>{" "}
        {d.title}
      </div>
    </div>
  );
}

function DayAdd({ date }: { date: string }) {
  const { fail } = useFeedback();
  const [text, setText] = useState("");
  return (
    <label className="week-add" title={`Adicionar tarefa em ${formatShortDate(date)}`}>
      <Plus size={13} />
      <input
        placeholder="Adicionar"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={async (e) => {
          if (e.key === "Enter" && text.trim()) {
            const value = text;
            setText("");
            await createTask({ title: value, dueDate: date }).catch((err) => {
              setText(value);
              fail(err);
            });
          }
        }}
      />
    </label>
  );
}
