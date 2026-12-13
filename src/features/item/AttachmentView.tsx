import { useEffect, useState } from "react";
import { ExternalLink, FolderOpen } from "lucide-react";
import { getAttachment } from "../../db/repositories/attachments";
import { useQuery } from "../../hooks/useQuery";
import { fileUrl, native } from "../../services/native";
import { useFeedback } from "../../state/feedback";

const IMAGE = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"];
const TEXT = ["txt", "md", "markdown", "csv", "json", "log", "xml", "yml", "yaml", "ini", "ts", "js", "py", "rs", "html", "css"];

/** Tipos com pré-visualização implementada dentro do app. Os demais abrem no programa padrão. */
export const previewKind = (ext: string): "image" | "pdf" | "text" | null =>
  IMAGE.includes(ext) ? "image" : ext === "pdf" ? "pdf" : TEXT.includes(ext) ? "text" : null;

export const formatSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

/**
 * Único caminho para mostrar um PDF num quadro. A extensão não basta: um "relatorio.pdf" que na
 * verdade é HTML rodaria scripts lá dentro, então a assinatura %PDF- é conferida no Rust antes.
 */
export function PdfFrame({ storedPath, url, name, className = "preview-frame" }: { storedPath: string; url: string; name: string; className?: string }) {
  const { data: realPdf } = useQuery(() => native.isStoredPdf(storedPath), [storedPath]);
  if (realPdf === undefined) return null;
  if (!realPdf) {
    return <p className="warn-text">Este arquivo tem extensão .pdf, mas o conteúdo não é um PDF. Por segurança, ele não é exibido aqui; abra no programa padrão se confiar na origem.</p>;
  }
  return <iframe className={className} src={url} title={name} />;
}

export function AttachmentView({ attachmentId }: { attachmentId: string }) {
  const { fail } = useFeedback();
  const { data: att } = useQuery(() => getAttachment(attachmentId), [attachmentId]);
  const [showPreview, setShowPreview] = useState(true);
  const [text, setText] = useState<string | null>(null);

  const kind = att ? previewKind(att.extension) : null;
  const url = att ? fileUrl(att.storedPath) : null;

  useEffect(() => {
    if (kind !== "text" || !url) return;
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((t) => setText(t.length > 200_000 ? `${t.slice(0, 200_000)}\n\n… (arquivo truncado na pré-visualização)` : t))
      .catch(() => setText(null));
  }, [kind, url]);

  if (!att) return null;

  return (
    <>
      <div className="attachment">
        <span className="ext">{att.extension || "arquivo"}</span>
        <span className="name" title={att.originalName}>
          {att.originalName}
        </span>
        <span className="faint" style={{ fontSize: 12 }}>
          {formatSize(att.size)}
        </span>
        {kind && (
          <button className="btn small ghost" onClick={() => setShowPreview((v) => !v)}>
            {showPreview ? "Ocultar prévia" : "Mostrar prévia"}
          </button>
        )}
        <button className="btn small" onClick={() => native.openAttachment(att.storedPath).catch((e) => fail(e, "Não foi possível abrir"))}>
          <ExternalLink /> Abrir no programa padrão
        </button>
        <button className="icon-btn small" title="Mostrar na pasta" onClick={() => native.revealAttachment(att.storedPath).catch(fail)}>
          <FolderOpen />
        </button>
      </div>
      {showPreview && url && kind === "image" && <img className="preview-img" src={url} alt={att.originalName} />}
      {showPreview && url && kind === "pdf" && <PdfFrame storedPath={att.storedPath} url={url} name={att.originalName} />}
      {showPreview && kind === "text" && text !== null && <pre className="preview-text">{text}</pre>}
      {!kind && <p className="faint" style={{ fontSize: 12.5 }}>Pré-visualização interna não disponível para arquivos .{att.extension || "?"} — use “Abrir no programa padrão”.</p>}
    </>
  );
}
