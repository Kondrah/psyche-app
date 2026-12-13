import { Check } from "lucide-react";
import { isOverdue, setDeadlineDone } from "../../db/repositories/deadlines";
import { formatDeadline, parseLocalDateTime, relativeDay, today } from "../../lib/dates";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { Deadline } from "../../types/models";

export function DeadlineRow({ d }: { d: Deadline }) {
  const { fail } = useFeedback();
  const { openEntity } = useOpener();
  const overdue = isOverdue(d);
  const hoursLeft = (parseLocalDateTime(d.dueAt).getTime() - Date.now()) / 3_600_000;
  const soon = !overdue && !d.doneAt && hoursLeft < 72;
  return (
    <div
      className={`deadline-row ${overdue ? "overdue" : ""} ${soon ? "soon" : ""} ${d.doneAt ? "done" : ""}`}
      onClick={() => openEntity({ type: "deadline", id: d.id })}
    >
      <button
        className={`task-check ${d.doneAt ? "done" : ""}`}
        role="checkbox"
        aria-checked={!!d.doneAt}
        aria-label={d.doneAt ? "Reabrir prazo" : "Concluir prazo"}
        onClick={(e) => {
          e.stopPropagation();
          setDeadlineDone(d.id, !d.doneAt).catch(fail);
        }}
      >
        {d.doneAt && <Check />}
      </button>
      <div className="when">
        {formatDeadline(d.dueAt)}
        <span className="rel">{overdue ? `atrasado · ${relativeDay(d.dueAt.slice(0, 10), today())}` : relativeDay(d.dueAt.slice(0, 10), today())}</span>
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="dt">{d.title}</div>
        {d.description && <div className="dd">{d.description}</div>}
      </div>
      <span className={`prio prio-${d.priority}`} />
    </div>
  );
}
