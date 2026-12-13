import { DependencyList, useCallback, useEffect, useRef, useState } from "react";
import { ChangeTopic, onChange } from "../lib/events";
import { errorMessage } from "../lib/util";

export interface QueryState<T> {
  data: T | undefined;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/**
 * Executa uma consulta assíncrona e a repete quando as dependências mudam ou quando um
 * dos tópicos de dados é alterado (via `emitChange`). Respostas antigas são descartadas
 * para evitar condição de corrida quando o usuário navega rapidamente.
 */
export function useQuery<T>(fn: () => Promise<T>, deps: DependencyList, topics: ChangeTopic[] = []): QueryState<T> {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback(() => {
    const id = ++seq.current;
    fnRef
      .current()
      .then((d) => {
        if (id === seq.current) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => {
        if (id === seq.current) setError(errorMessage(e));
      })
      .finally(() => {
        if (id === seq.current) setLoading(false);
      });
  }, []);

  useEffect(() => {
    setLoading(true);
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const topicKey = topics.join(",");
  useEffect(() => {
    if (!topicKey) return;
    const wanted = new Set(topicKey.split(","));
    let timer: number | undefined;
    const off = onChange((t) => {
      if (!wanted.has(t)) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(run, 30);
    });
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, [topicKey, run]);

  return { data, loading, error, reload: run };
}
