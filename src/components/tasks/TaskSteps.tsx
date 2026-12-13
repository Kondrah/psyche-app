import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Plus, X } from "lucide-react";
import { addStep, deleteStep, listSteps, renameStep, reorderSteps, setStepDone, TaskStep } from "../../db/repositories/tasks";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";

/**
 * Etapas de uma tarefa: uma lista de conferência simples (sem data nem prioridade). Cada etapa
 * grava na hora; a tarefa mostra "2/5" nas listas.
 */
export function TaskSteps({ taskId }: { taskId: string }) {
  const { fail } = useFeedback();
  const { data: steps = [] } = useQuery(() => listSteps(taskId), [taskId], ["tasks"]);
  const [text, setText] = useState("");
  const done = steps.filter((s) => s.doneAt).length;

  const add = async () => {
    const value = text;
    if (!value.trim()) return;
    // Limpa já: quem digita rápido começa a próxima etapa antes de a gravação terminar.
    setText("");
    try {
      await addStep(taskId, value);
    } catch (e) {
      setText(value);
      fail(e);
    }
  };
  const move = (i: number, dir: -1 | 1) => {
    const ids = steps.map((s) => s.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    reorderSteps(ids).catch(fail);
  };

  return (
    <div className="field task-steps-field">
      <label>
        Etapas{steps.length > 0 && <span className="faint"> · {done} de {steps.length}</span>}
      </label>
      {steps.length > 0 && (
        <div className="steps-bar" aria-hidden>
          <span style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
      )}
      <ul className="steps-list">
        {steps.map((s, i) => (
          <StepRow key={s.id} step={s} first={i === 0} last={i === steps.length - 1} onMove={(d) => move(i, d)} />
        ))}
      </ul>
      <div className="steps-add">
        <Plus size={14} aria-hidden />
        <input
          className="input bare"
          value={text}
          placeholder="Adicionar etapa (Enter)"
          aria-label="Nova etapa"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              void add();
            }
          }}
        />
      </div>
    </div>
  );
}

function StepRow({ step, first, last, onMove }: { step: TaskStep; first: boolean; last: boolean; onMove: (dir: -1 | 1) => void }) {
  const { fail } = useFeedback();
  const [title, setTitle] = useState(step.title);
  const commit = () => {
    if (title.trim() && title !== step.title) renameStep(step.id, title).catch(fail);
    else setTitle(step.title);
  };
  return (
    <li className={`step-row ${step.doneAt ? "done" : ""}`}>
      <button
        className={`task-check ${step.doneAt ? "done" : ""}`}
        role="checkbox"
        aria-checked={!!step.doneAt}
        aria-label={step.doneAt ? `Desmarcar ${step.title}` : `Concluir ${step.title}`}
        onClick={() => setStepDone(step.id, !step.doneAt).catch(fail)}
      >
        {step.doneAt && <Check />}
      </button>
      <input
        className="input bare"
        value={title}
        aria-label="Etapa"
        onChange={(e) => setTitle(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <span className="step-actions">
        <button className="icon-btn small" aria-label="Subir etapa" disabled={first} onClick={() => onMove(-1)}>
          <ArrowUp />
        </button>
        <button className="icon-btn small" aria-label="Descer etapa" disabled={last} onClick={() => onMove(1)}>
          <ArrowDown />
        </button>
        <button className="icon-btn small" aria-label="Remover etapa" onClick={() => deleteStep(step.id).catch(fail)}>
          <X />
        </button>
      </span>
    </li>
  );
}
