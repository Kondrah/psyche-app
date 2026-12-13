import { ReactNode } from "react";
import { BUILTIN_COVERS } from "../../config/areas";

/** Recorte de uma das gravuras embutidas, para os estados vazios. `at` = ponto focal em % (x, y). */
export interface Vignette {
  cover: keyof typeof BUILTIN_COVERS;
  at?: [number, number];
}

export function Empty({
  title,
  children,
  mark = "∅",
  inline,
  vignette,
}: {
  title?: string;
  children?: ReactNode;
  mark?: string;
  inline?: boolean;
  vignette?: Vignette;
}) {
  if (inline) return <div className="empty inline">{children ?? title}</div>;
  const v = vignette && BUILTIN_COVERS[vignette.cover];
  const [x, y] = vignette?.at ?? [50, v?.position ?? 50];
  return (
    <div className="empty">
      {v ? (
        <div className="empty-vignette" aria-hidden style={{ backgroundImage: `url(${v.src})`, backgroundPosition: `${x}% ${y}%` }} />
      ) : (
        <div className="empty-mark">{mark}</div>
      )}
      {title && <div className="empty-title">{title}</div>}
      {children && <div>{children}</div>}
    </div>
  );
}

/** Carregamento discreto: linhas-esqueleto no lugar do conteúdo (o texto fica para leitores de tela). */
export function Loading({ text = "Carregando…", lines = 3 }: { text?: string; lines?: number }) {
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="sr-only">{text}</span>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton-line" style={{ width: `${[92, 78, 64, 86, 70][i % 5]}%` }} aria-hidden />
      ))}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="error-box">
      {error}
      {onRetry && (
        <>
          {" "}
          <button className="btn small ghost" onClick={onRetry}>
            Tentar novamente
          </button>
        </>
      )}
    </div>
  );
}
