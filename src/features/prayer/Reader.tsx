import { ReactNode, useEffect, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import { getSetting, setSetting } from "../../db/repositories/settings";

export interface ReaderContent {
  title: string;
  text: string;
  source?: string;
  footer?: ReactNode;
}

const SIZES = [18, 20, 22, 25, 28, 32];

/**
 * Modo de leitura contemplativa: cobre a navegação, usa tipografia serifada ampla e deixa só
 * controles discretos. O tamanho do texto escolhido é lembrado. Esc fecha.
 */
export function Reader({ content, onClose }: { content: ReaderContent; onClose: () => void }) {
  const [size, setSize] = useState(2);
  useEffect(() => {
    getSetting<number>("prayer.readerSize", 2).then((s) => setSize(Math.max(0, Math.min(SIZES.length - 1, s))), () => undefined);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const change = (d: number) => {
    const n = Math.max(0, Math.min(SIZES.length - 1, size + d));
    setSize(n);
    setSetting("prayer.readerSize", n).catch(() => undefined);
  };
  return (
    <div className="reader" role="dialog" aria-label={content.title}>
      <div className="reader-tools">
        <button className="icon-btn" onClick={() => change(-1)} aria-label="Diminuir texto" disabled={size === 0}>
          <Minus />
        </button>
        <button className="icon-btn" onClick={() => change(1)} aria-label="Aumentar texto" disabled={size === SIZES.length - 1}>
          <Plus />
        </button>
        <button className="icon-btn" onClick={onClose} aria-label="Fechar leitura (Esc)">
          <X />
        </button>
      </div>
      <article className="reader-page" style={{ fontSize: SIZES[size] }}>
        <h1>{content.title}</h1>
        <div className="reader-rule" aria-hidden>
          ✠
        </div>
        <div className="reader-text">{content.text}</div>
        {content.source && <p className="reader-source">{content.source}</p>}
        {content.footer}
      </article>
    </div>
  );
}
