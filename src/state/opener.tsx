import { createContext, ReactNode, useCallback, useContext, useState } from "react";
import { useNavigate } from "react-router-dom";
import { DeadlineDialog } from "../components/dialogs/DeadlineDialog";
import { TaskDialog } from "../components/dialogs/TaskDialog";
import { EntityRef } from "../types/models";

/**
 * Abre qualquer entidade a partir de qualquer lugar (busca, relações, painéis):
 * páginas navegam para o editor; tarefas e prazos abrem um diálogo de edição.
 */
interface OpenerCtx {
  openEntity: (ref: EntityRef) => void;
  newDeadline: (defaults?: { dueAt?: string; relateTo?: EntityRef }) => void;
}

const Ctx = createContext<OpenerCtx | null>(null);

type Dialog =
  | { kind: "task"; id: string }
  | { kind: "deadline"; id: string | null; dueAt?: string; relateTo?: EntityRef };

export function OpenerProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const openEntity = useCallback(
    (ref: EntityRef) => {
      if (ref.type === "item") navigate(`/item/${ref.id}`);
      else if (ref.type === "subject") navigate(`/estudos/materia/${ref.id}`);
      else if (ref.type === "transaction") navigate(`/tesouro/movimentacoes?tx=${ref.id}`);
      else if (ref.type === "project") navigate(`/projetos/${ref.id}`);
      else if (ref.type === "task") setDialog({ kind: "task", id: ref.id });
      else setDialog({ kind: "deadline", id: ref.id });
    },
    [navigate],
  );

  const newDeadline = useCallback<OpenerCtx["newDeadline"]>((d) => setDialog({ kind: "deadline", id: null, ...d }), []);

  return (
    <Ctx.Provider value={{ openEntity, newDeadline }}>
      {children}
      {dialog?.kind === "task" && <TaskDialog id={dialog.id} onClose={() => setDialog(null)} />}
      {dialog?.kind === "deadline" && (
        <DeadlineDialog id={dialog.id} defaultDueAt={dialog.dueAt} relateTo={dialog.relateTo} onClose={() => setDialog(null)} />
      )}
    </Ctx.Provider>
  );
}

export function useOpener(): OpenerCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useOpener fora do OpenerProvider");
  return c;
}
