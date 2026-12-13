import { useState } from "react";
import { Plus } from "lucide-react";
import { PRIORITY_LABEL } from "../../config/areas";
import { createTask } from "../../db/repositories/tasks";
import { useFeedback } from "../../state/feedback";
import { Priority } from "../../types/models";

/** Criação de tarefa em uma linha: título, prioridade e (opcionalmente) data. Enter cria. */
export function TaskComposer({ date, allowDate, projectId, placeholder = "Nova tarefa…" }: { date: string | null; allowDate?: boolean; projectId?: string; placeholder?: string }) {
  const { fail } = useFeedback();
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState<Priority>(0);
  const [due, setDue] = useState<string>(date ?? "");

  const submit = async () => {
    const value = title;
    if (!value.trim()) return;
    // Limpa antes de gravar: o que for digitado em seguida já é a próxima tarefa.
    setTitle("");
    const p = priority;
    setPriority(0);
    try {
      await createTask({ title: value, priority: p, dueDate: allowDate ? due || null : date, projectId });
    } catch (e) {
      setTitle(value);
      setPriority(p);
      fail(e, "Não foi possível criar a tarefa");
    }
  };

  return (
    <div className="composer">
      <Plus />
      <input
        className="title"
        placeholder={placeholder}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        aria-label="Título da nova tarefa"
      />
      {title && (
        <>
          <select className="select" value={priority} onChange={(e) => setPriority(Number(e.target.value) as Priority)} aria-label="Prioridade">
            {PRIORITY_LABEL.map((l, i) => (
              <option key={i} value={i}>
                {i === 0 ? "Prioridade" : l}
              </option>
            ))}
          </select>
          {allowDate && <input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Data" />}
          <button className="btn small" onClick={submit}>
            Adicionar
          </button>
        </>
      )}
    </div>
  );
}
