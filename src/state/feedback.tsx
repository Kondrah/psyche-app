import { createContext, ReactNode, useCallback, useContext, useRef, useState } from "react";
import { Modal } from "../components/ui/Modal";
import { friendlyError } from "../lib/util";

interface Toast {
  id: number;
  text: string;
  tone: "ok" | "error" | "info";
  action?: ToastAction;
  /** Segunda ação, mais discreta (ex.: "Abrir" ao lado de "Desfazer"). */
  secondary?: ToastAction;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}

interface FeedbackCtx {
  toast: (text: string, tone?: Toast["tone"], action?: ToastAction, secondary?: ToastAction) => void;
  /** Exibe um erro de forma compreensível (e registra os detalhes no console). */
  fail: (e: unknown, context?: string) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  /** Pede um texto curto ao usuário; resolve `null` se cancelado. */
  prompt: (title: string, initial?: string, placeholder?: string) => Promise<string | null>;
}

interface PromptState {
  title: string;
  value: string;
  placeholder?: string;
  resolve: (v: string | null) => void;
}

const Ctx = createContext<FeedbackCtx | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const seq = useRef(0);

  const toast = useCallback<FeedbackCtx["toast"]>((text, tone = "info", action, secondary) => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, text, tone, action, secondary }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 7000 : 3800);
  }, []);

  const fail = useCallback<FeedbackCtx["fail"]>(
    (e, context) => {
      console.error(context ?? "Erro", e);
      toast(context ? `${context}. ${friendlyError(e)}` : friendlyError(e), "error");
    },
    [toast],
  );

  const confirm = useCallback<FeedbackCtx["confirm"]>(
    (opts) => new Promise<boolean>((resolve) => setPending({ ...opts, resolve })),
    [],
  );

  const [asking, setAsking] = useState<PromptState | null>(null);
  const prompt = useCallback<FeedbackCtx["prompt"]>(
    (title, initial = "", placeholder) => new Promise((resolve) => setAsking({ title, value: initial, placeholder, resolve })),
    [],
  );
  const answer = (v: string | null) => {
    asking?.resolve(v === null ? null : v.trim() || null);
    setAsking(null);
  };

  const close = (v: boolean) => {
    pending?.resolve(v);
    setPending(null);
  };

  return (
    <Ctx.Provider value={{ toast, fail, confirm, prompt }}>
      {children}
      {asking && (
        <Modal
          title={asking.title}
          onClose={() => answer(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => answer(null)}>
                Cancelar
              </button>
              <button className="btn primary" onClick={() => answer(asking.value)}>
                OK
              </button>
            </>
          }
        >
          <input
            className="input"
            autoFocus
            value={asking.value}
            placeholder={asking.placeholder}
            onChange={(e) => setAsking({ ...asking, value: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && answer(asking.value)}
          />
        </Modal>
      )}
      {pending && (
        <Modal
          title={pending.title}
          onClose={() => close(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => close(false)}>
                Cancelar
              </button>
              <button className={`btn ${pending.danger ? "danger" : "primary"}`} onClick={() => close(true)} autoFocus>
                {pending.confirmLabel ?? "Confirmar"}
              </button>
            </>
          }
        >
          {typeof pending.body === "string" ? <p>{pending.body}</p> : pending.body}
        </Modal>
      )}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`}>
            <span>{t.text}</span>
            {[t.action, t.secondary].map(
              (a) =>
                a && (
                  <button
                    key={a.label}
                    onClick={() => {
                      a.run();
                      setToasts((all) => all.filter((x) => x.id !== t.id));
                    }}
                  >
                    {a.label}
                  </button>
                ),
            )}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useFeedback(): FeedbackCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error("useFeedback fora do FeedbackProvider");
  return c;
}
