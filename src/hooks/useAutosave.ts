import { useCallback, useEffect, useRef, useState } from "react";

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

/**
 * Gravações pendentes de todas as telas abertas. Ao sair do app pela bandeja, o processo é
 * encerrado pelo Rust sem `beforeunload` garantido: antes disso a interface chama `flushAll()`.
 */
const flushers = new Set<() => Promise<void>>();

/** Grava tudo o que está pendente em qualquer editor aberto (usado antes de encerrar o app). */
export async function flushAll(): Promise<void> {
  await Promise.allSettled([...flushers].map((f) => f()));
}

/**
 * Salvamento automático com debounce. As alterações são acumuladas e gravadas após uma
 * pausa curta na digitação; ao sair da página (desmontar) ou fechar a janela, qualquer
 * alteração pendente é gravada imediatamente para não haver perda de conteúdo.
 */
export function useAutosave<T extends object>(save: (patch: T) => Promise<void>, delay = 700) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const pending = useRef<T | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const saveRef = useRef(save);
  saveRef.current = save;
  const chain = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const patch = pending.current;
    if (!patch) return chain.current;
    pending.current = null;
    setStatus("saving");
    // Encadeia gravações para que nunca rodem fora de ordem.
    chain.current = chain.current
      .then(() => saveRef.current(patch))
      .then(() => setStatus((s) => (s === "saving" ? "saved" : s)))
      .catch((e) => {
        console.error("Falha no salvamento automático", e);
        pending.current = { ...patch, ...(pending.current ?? {}) };
        setStatus("error");
      });
    return chain.current;
  }, []);

  const schedule = useCallback(
    (patch: T) => {
      pending.current = { ...(pending.current ?? ({} as T)), ...patch };
      setStatus("pending");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, delay);
    },
    [delay, flush],
  );

  useEffect(() => {
    const before = () => void flush();
    window.addEventListener("beforeunload", before);
    flushers.add(flush);
    return () => {
      flushers.delete(flush);
      window.removeEventListener("beforeunload", before);
      void flush();
    };
  }, [flush]);

  return { schedule, flush, status };
}

export function statusLabel(s: SaveStatus): string {
  switch (s) {
    case "pending":
    case "saving":
      return "Salvando…";
    case "saved":
      return "Salvo";
    case "error":
      return "Erro ao salvar — tentando de novo ao editar";
    default:
      return "";
  }
}
