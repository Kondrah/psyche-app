import { ReactNode, useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

interface Props {
  title?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  className?: string;
  bare?: boolean;
  /** Nome do diálogo para leitores de tela quando não há título visível. */
  label?: string;
}

/** Diálogos abertos, do mais antigo ao mais recente: só o do topo responde ao Esc e prende o Tab. */
const stack: symbol[] = [];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

const focusables = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);

/**
 * Diálogo modal acessível: recebe o foco ao abrir (o campo com `autoFocus`, senão o primeiro
 * controle), mantém o Tab dentro dele, fecha com Esc só o diálogo do topo e devolve o foco a
 * quem o abriu.
 */
export function Modal({ title, onClose, children, footer, wide, className = "", bare, label }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const id = Symbol("modal");
    stack.push(id);
    const opener = document.activeElement as HTMLElement | null;
    const box = ref.current;
    // O React já focou um `autoFocus` de dentro? Então fica; senão, o primeiro controle do corpo.
    if (box && !box.contains(document.activeElement)) {
      const body = box.querySelector<HTMLElement>(".modal-body") ?? box;
      (focusables(body)[0] ?? focusables(box)[0] ?? box).focus();
    }
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        closeRef.current();
      } else if (e.key === "Tab" && box) {
        const items = focusables(box);
        if (!items.length) {
          e.preventDefault();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (!active || !box.contains(active)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      const i = stack.indexOf(id);
      if (i >= 0) stack.splice(i, 1);
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        className={`modal ${wide ? "wide" : ""} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title && !bare ? titleId : undefined}
        aria-label={!title || bare ? label : undefined}
        tabIndex={-1}
      >
        {bare ? (
          children
        ) : (
          <>
            {title && (
              <div className="modal-head">
                <span className="grow" id={titleId}>
                  {title}
                </span>
                <button className="icon-btn small" onClick={onClose} aria-label="Fechar">
                  <X />
                </button>
              </div>
            )}
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-foot">{footer}</div>}
          </>
        )}
      </div>
    </div>
  );
}
