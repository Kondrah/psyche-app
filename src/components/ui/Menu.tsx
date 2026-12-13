import { ComponentType, ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, LucideProps } from "lucide-react";

export type MenuEntry =
  | {
      label: string;
      icon?: ComponentType<LucideProps>;
      /** Sem `onSelect`, o item precisa de `children`: abre um submenu no lugar. */
      onSelect?: () => void;
      /** Submenu: ao clicar, as opções aparecem no mesmo menu, com um "voltar". */
      children?: MenuEntry[];
      danger?: boolean;
      hidden?: boolean;
      /** Marca a opção atual (ex.: a área em que o registro está). */
      checked?: boolean;
    }
  | "sep";

interface OpenState {
  x: number;
  y: number;
  entries: MenuEntry[];
}

/**
 * Menu contextual/suspenso. `open` aceita um evento de clique (posiciona abaixo do botão)
 * ou de botão direito (posiciona no cursor).
 */
export function useMenu(): [(e: React.MouseEvent, entries: MenuEntry[]) => void, ReactNode] {
  const [state, setState] = useState<OpenState | null>(null);

  const open = useCallback((e: React.MouseEvent, entries: MenuEntry[]) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "contextmenu") setState({ x: e.clientX, y: e.clientY, entries });
    else {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      setState({ x: r.right, y: r.bottom + 4, entries });
    }
  }, []);

  const node = state ? <MenuView {...state} onClose={() => setState(null)} /> : null;
  return [open, node];
}

function MenuView({ x, y, entries, onClose }: OpenState & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [stack, setStack] = useState<{ label: string; entries: MenuEntry[] }[]>([]);
  const shown = stack.length ? stack[stack.length - 1].entries : entries;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setPos({
      left: Math.max(8, Math.min(x - (x > window.innerWidth / 2 ? w : 0), window.innerWidth - w - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - h - 8)),
    });
  }, [x, y, stack.length]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", down);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return createPortal(
    <div className="menu" ref={ref} style={pos} role="menu">
      {stack.length > 0 && (
        <>
          <button role="menuitem" className="menu-item menu-back" onClick={() => setStack((s) => s.slice(0, -1))}>
            <ChevronLeft />
            {stack[stack.length - 1].label}
          </button>
          <div className="menu-sep" />
        </>
      )}
      <div className="menu-scroll">
      {shown.map((e, i) =>
        e === "sep" ? (
          <div key={i} className="menu-sep" />
        ) : e.hidden ? null : (
          <button
            key={i}
            role="menuitem"
            className={`menu-item ${e.danger ? "danger" : ""} ${e.checked ? "checked" : ""}`}
            onClick={() => {
              if (e.children) {
                setStack((s) => [...s, { label: e.label, entries: e.children! }]);
                return;
              }
              onClose();
              e.onSelect?.();
            }}
          >
            {e.checked ? <Check /> : e.icon && <e.icon />}
            <span className="menu-label">{e.label}</span>
            {e.children && <ChevronRight className="menu-more" />}
          </button>
        ),
      )}
      </div>
    </div>,
    document.body,
  );
}
