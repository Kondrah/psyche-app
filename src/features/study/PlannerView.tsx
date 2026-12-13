import { useState } from "react";
import { ChevronLeft, ChevronRight, Hourglass, ListChecks, Plus } from "lucide-react";
import { academicDeadlines, listSessions, moveSession } from "../../db/repositories/study";
import { useQuery } from "../../hooks/useQuery";
import { addDays, formatShortDate, formatWeekday, startOfWeek, today, weekDays } from "../../lib/dates";
import { formatMinutes } from "../../lib/timer";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { useStudy } from "./StudyPage";
import { Dot, useStudyRefs } from "./shared";

const DRAG = "application/x-psyche-session";

/**
 * Planejador semanal de estudos. Arrastar uma sessão para outro dia também move a tarefa
 * vinculada em Hoje/Semana: é o mesmo compromisso, não uma cópia.
 */
export function PlannerView() {
  const refs = useStudyRefs();
  const { fail } = useFeedback();
  const { openEntity } = useOpener();
  const { planSession, editSession } = useStudy();
  const [start, setStart] = useState(() => startOfWeek(today()));
  const days = weekDays(start);
  const t = today();
  const { data: sessions = [] } = useQuery(() => listSessions({ from: start, to: days[6] }), [start], ["study", "tasks"]);
  const { data: deadlines = [] } = useQuery(() => academicDeadlines(start, days[6]), [start], ["deadlines", "relations"]);

  const plannedMin = sessions.filter((s) => s.status === "planned").reduce((a, s) => a + (s.plannedMinutes ?? 0), 0);
  const doneMin = sessions.filter((s) => s.status === "done").reduce((a, s) => a + (s.durationSeconds ?? 0) / 60, 0);

  return (
    <>
      <div className="period-bar">
        <button className="icon-btn" onClick={() => setStart(addDays(start, -7))} aria-label="Semana anterior">
          <ChevronLeft />
        </button>
        <span className="period-label">
          {formatShortDate(start)} – {formatShortDate(days[6])}
        </span>
        <button className="icon-btn" onClick={() => setStart(addDays(start, 7))} aria-label="Próxima semana">
          <ChevronRight />
        </button>
        {start !== startOfWeek(t) && (
          <button className="btn ghost small" onClick={() => setStart(startOfWeek(t))}>
            Esta semana
          </button>
        )}
        <span className="grow" />
        <span className="muted small">
          planejado {formatMinutes(plannedMin)} · estudado {formatMinutes(doneMin)}
        </span>
      </div>
      <div className="week planner">
        {days.map((d) => {
          const list = sessions.filter((s) => s.date === d);
          const dl = deadlines.filter((x) => x.dueAt.startsWith(d));
          return (
            <div
              key={d}
              className={`week-col ${d === t ? "today" : ""}`}
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes(DRAG)) {
                  e.preventDefault();
                  e.currentTarget.classList.add("drop");
                }
              }}
              onDragLeave={(e) => e.currentTarget.classList.remove("drop")}
              onDrop={(e) => {
                e.preventDefault();
                e.currentTarget.classList.remove("drop");
                const sid = e.dataTransfer.getData(DRAG);
                if (sid) moveSession(sid, d).catch(fail);
              }}
            >
              <div className="week-col-head">
                <span>{formatWeekday(d)}</span>
                <span className="mono faint">{formatShortDate(d)}</span>
              </div>
              <div className="week-col-body">
                {dl.map((x) => (
                  <button key={x.id} className={`plan-deadline ${x.doneAt ? "done" : ""}`} onClick={() => openEntity({ type: "deadline", id: x.id })}>
                    <Hourglass size={12} /> {x.dueAt.slice(11, 16)} {x.title}
                  </button>
                ))}
                {list.map((s) => (
                  <div
                    key={s.id}
                    className={`plan-card ${s.status} ${s.status === "planned" && s.date < t ? "late" : ""}`}
                    draggable={s.status === "planned"}
                    onDragStart={(e) => e.dataTransfer.setData(DRAG, s.id)}
                    onClick={() => editSession(s.id)}
                    style={{ borderLeftColor: refs.subjectColor(s.subjectId) }}
                  >
                    <div className="plan-card-title">{refs.subjectName(s.subjectId)}</div>
                    {s.topicId && <div className="muted small">{refs.topicTitle(s.topicId)}</div>}
                    <div className="plan-card-meta">
                      {s.status === "done" ? `✓ ${formatMinutes((s.durationSeconds ?? 0) / 60)}` : s.plannedMinutes ? formatMinutes(s.plannedMinutes) : ""}
                      {s.taskId && <ListChecks size={11} aria-label="Tem tarefa vinculada" />}
                      {s.taskDone && s.status === "planned" && <span className="faint">tarefa feita</span>}
                    </div>
                  </div>
                ))}
                <button className="week-add" onClick={() => planSession({ date: d })} aria-label={`Planejar sessão em ${formatShortDate(d)}`}>
                  <Plus size={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="muted small" style={{ marginTop: 12 }}>
        Arraste sessões planejadas entre os dias. Prazos aparecem aqui quando estão relacionados a uma matéria (crie-os na página da matéria).{" "}
        <Dot color="var(--c-text-3)" /> A borda colorida identifica a matéria.
      </p>
    </>
  );
}
