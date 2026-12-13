import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Archive, ArchiveRestore, Eye, ExternalLink, FileText, FolderOpen, RefreshCw, Star, Trash2, X } from "lucide-react";
import { listCategories } from "../../db/repositories/categories";
import { DocEntry, Folder, getExtractedText, renameDocument, saveExtraction, setFolder, setFileHash } from "../../db/repositories/documents";
import { deleteItem, setArchived, updateItem } from "../../db/repositories/items";
import { useQuery } from "../../hooks/useQuery";
import { formatDateTime } from "../../lib/dates";
import { groupOf, GROUP_LABEL, isExtractable, isPreviewable } from "../../lib/filetypes";
import { extractText } from "../../services/documents/extract";
import { fileUrl, native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { TagEditor } from "../../components/page/TagEditor";
import { RelationsPanel } from "../../components/relations/RelationsPanel";
import { formatSize, PdfFrame } from "../item/AttachmentView";
import { folderOptions } from "./folders";
import { getExpiry, REMIND_DAYS, setExpiry } from "../../db/repositories/docExpiry";

export const TEXT_STATUS_LABEL = {
  pending: "ainda não indexado",
  indexed: "indexado na busca",
  empty: "sem texto extraível (digitalizado?)",
  unsupported: "formato sem extração de texto",
  failed: "falha ao ler o texto",
} as const;

/** Painel de detalhes: metadados, estado do arquivo, organização, relações e ações. */
export function DocDetails({ doc, folders, onClose, previewRequest = 0 }: { doc: DocEntry; folders: Folder[]; onClose: () => void; previewRequest?: number }) {
  const navigate = useNavigate();
  const { fail, toast, confirm } = useFeedback();
  const [title, setTitle] = useState(doc.title);
  const [preview, setPreview] = useState(false);
  // Duplo clique na lista pede a pré-visualização sem o painel precisar estar aberto antes.
  useEffect(() => {
    if (previewRequest) setPreview(true);
  }, [previewRequest]);
  const [busy, setBusy] = useState(false);
  const { data: categories = [] } = useQuery(() => listCategories("document"), [], ["categories"]);
  useEffect(() => setTitle(doc.title), [doc.id, doc.title]);
  const f = doc.file;

  const reindex = async () => {
    if (!f) return;
    setBusy(true);
    try {
      const bytes = await native.readStoredFile(f.storedPath);
      if (!f.sha256) await setFileHash(f.attachmentId, await native.hashStoredFile(f.storedPath));
      const r = await extractText(f.extension, bytes);
      await saveExtraction(doc.id, f.attachmentId, r.status, r.text);
      toast(r.status === "indexed" ? `Texto indexado (${r.text.length.toLocaleString("pt-BR")} caracteres).` : TEXT_STATUS_LABEL[r.status], r.status === "failed" ? "error" : "ok");
    } catch (e) {
      fail(e, "Não foi possível ler o arquivo");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (
      !(await confirm({
        title: `Excluir “${doc.title || "documento"}”?`,
        body: f ? "O documento sai do catálogo e a cópia guardada na pasta do app é apagada. O arquivo original, onde quer que esteja, não é afetado." : "O documento e suas relações serão excluídos.",
        confirmLabel: "Excluir",
        danger: true,
      }))
    )
      return;
    try {
      const stored = await deleteItem(doc.id);
      if (stored) await native.deleteAttachment(stored).catch(() => undefined);
      toast("Documento excluído.");
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <aside className="doc-details">
      <div className="doc-details-head">
        <span className="ext-badge big">{f ? f.extension || "?" : "doc"}</span>
        <span className="grow" />
        <button className={`icon-btn small ${doc.favorite ? "fav" : ""}`} title="Favorito" onClick={() => updateItem(doc.id, { favorite: !doc.favorite }).catch(fail)}>
          <Star />
        </button>
        <button className="icon-btn small" onClick={onClose} aria-label="Fechar detalhes">
          <X />
        </button>
      </div>
      <input
        className="input bare doc-title-input"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => title.trim() && title !== doc.title && renameDocument(doc.id, title).then(() => toast("Renomeado.", "ok"), fail)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        aria-label="Nome do documento"
      />
      {f?.missing && <p className="warn-text">O arquivo guardado não foi encontrado na pasta do app. Restaure um backup ou importe o arquivo de novo.</p>}

      <div className="doc-actions">
        {f && (
          <>
            <button className="btn small" onClick={() => native.openAttachment(f.storedPath).catch((e) => fail(e, "Não foi possível abrir"))} disabled={f.missing}>
              <ExternalLink /> Abrir
            </button>
            {isPreviewable(f.extension) && (
              <button className="btn small ghost" onClick={() => setPreview(true)} disabled={f.missing}>
                <Eye /> Pré-visualizar
              </button>
            )}
            <button className="icon-btn small" title="Mostrar na pasta do sistema" onClick={() => native.revealAttachment(f.storedPath).catch(fail)} disabled={f.missing}>
              <FolderOpen />
            </button>
          </>
        )}
        <button className="btn small ghost" onClick={() => navigate(`/item/${doc.id}`)}>
          <FileText /> {f ? "Anotações" : "Abrir"}
        </button>
      </div>

      <dl className="lit-facts doc-facts">
        {f && (
          <>
            <dt>Arquivo</dt>
            <dd title={f.originalName}>{f.originalName}</dd>
            <dt>Formato</dt>
            <dd>
              {GROUP_LABEL[groupOf(f.extension)]} (.{f.extension || "?"})
            </dd>
            <dt>Tamanho</dt>
            <dd>{formatSize(f.size)}</dd>
            {f.sourceModifiedAt && (
              <>
                <dt>Modificado</dt>
                <dd>{formatDateTime(f.sourceModifiedAt)} (original)</dd>
              </>
            )}
            <dt>Importado</dt>
            <dd>{formatDateTime(f.importedAt)}</dd>
            <dt>Situação</dt>
            <dd>
              armazenado · {isPreviewable(f.extension) ? "visualizável" : "abre no programa padrão"} · {TEXT_STATUS_LABEL[f.textStatus]}
              {f.textStatus === "indexed" && ` (${f.textChars.toLocaleString("pt-BR")} caracteres)`}
            </dd>
            {f.sha256 && (
              <>
                <dt title="Resumo único do conteúdo (SHA-256): arquivos com a mesma impressão digital são cópias idênticas.">Impressão digital</dt>
                <dd className="code small" title={`SHA-256: ${f.sha256}`}>
                  {f.sha256.slice(0, 16)}…
                </dd>
              </>
            )}
          </>
        )}
        {!f && (
          <>
            <dt>Tipo</dt>
            <dd>Documento escrito no app</dd>
          </>
        )}
        <dt>Atualizado</dt>
        <dd>{formatDateTime(doc.updatedAt)}</dd>
      </dl>
      {f && isExtractable(f.extension) && (
        <button className="btn ghost small" onClick={reindex} disabled={busy || f.missing}>
          <RefreshCw /> {f.textStatus === "pending" ? "Extrair texto para a busca" : "Extrair o texto de novo"}
        </button>
      )}

      <ExpiryField itemId={doc.id} />
      <div className="field">
        <label>Pasta</label>
        <select className="select" value={doc.folderId ?? ""} onChange={(e) => setFolder([doc.id], e.target.value || null).catch(fail)}>
          <option value="">Sem pasta</option>
          {folderOptions(folders).map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>Categoria</label>
        <select className="select" value={doc.categoryId ?? ""} onChange={(e) => updateItem(doc.id, { categoryId: e.target.value || null }).catch(fail)}>
          <option value="">Sem categoria</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>Tags</label>
        <TagEditor entity={{ type: "item", id: doc.id }} />
      </div>
      <div className="field">
        <label>Relações (matérias, páginas, tarefas, prazos)</label>
        <RelationsPanel entity={{ type: "item", id: doc.id }} compact />
      </div>

      <div className="doc-actions" style={{ marginTop: 16 }}>
        <button className="btn ghost small" onClick={() => setArchived(doc.id, !doc.archived).catch(fail)}>
          {doc.archived ? <ArchiveRestore /> : <Archive />} {doc.archived ? "Desarquivar" : "Arquivar"}
        </button>
        <button className="btn ghost small danger-text" onClick={remove}>
          <Trash2 /> Excluir
        </button>
      </div>
      {preview && f && <PreviewModal doc={doc} onClose={() => setPreview(false)} />}
    </aside>
  );
}

/** Pré-visualização interna: imagem, PDF, texto puro; DOCX e XLSX mostram o texto extraído. */
function PreviewModal({ doc, onClose }: { doc: DocEntry; onClose: () => void }) {
  const f = doc.file!;
  const url = fileUrl(f.storedPath);
  const group = groupOf(f.extension);
  const textLike = ["text", "markdown"].includes(group) || f.extension === "csv";
  const extracted = f.extension === "docx" || f.extension === "xlsx";
  const { data: text } = useQuery(
    async () => {
      if (extracted) return (await getExtractedText(doc.id)) ?? (await extractText(f.extension, await native.readStoredFile(f.storedPath))).text;
      if (textLike && url) return (await fetch(url).then((r) => r.text())).slice(0, 300_000);
      return null;
    },
    [doc.id],
  );
  return (
    <Modal title={doc.title || f.originalName} onClose={onClose} wide className="preview-modal">
      {group === "image" && url && <img className="preview-img" src={url} alt={f.originalName} />}
      {f.extension === "pdf" && url && <PdfFrame storedPath={f.storedPath} url={url} name={f.originalName} className="preview-frame tall" />}
      {(textLike || extracted) && (
        <>
          {extracted && <p className="muted small">Texto extraído, sem formatação. Para ver o documento como foi feito, use “Abrir”.</p>}
          <pre className="preview-text">{text ?? "Carregando…"}</pre>
        </>
      )}
    </Modal>
  );
}

/** Validade (passaporte, CNH, garantia, contrato): gera um prazo vinculado com lembrete antecipado. */
function ExpiryField({ itemId }: { itemId: string }) {
  const { fail, toast } = useFeedback();
  const { data: exp } = useQuery(() => getExpiry(itemId), [itemId], ["documents", "deadlines"]);
  const save = (date: string | null, days: number) =>
    setExpiry(itemId, date, days).then(() => toast(date ? "Prazo de vencimento criado em Prazos, com lembrete." : "Validade retirada.", "ok"), fail);
  return (
    <div className="field" style={{ marginTop: 16 }}>
      <label>Validade (opcional)</label>
      <div className="toolbar" style={{ gap: 6 }}>
        <input className="input" type="date" value={exp?.expiresOn ?? ""} onChange={(e) => save(e.target.value || null, exp?.remindDays ?? 30)} aria-label="Data de vencimento" />
        {exp && (
          <select className="select" value={exp.remindDays} onChange={(e) => save(exp.expiresOn, Number(e.target.value))} aria-label="Lembrar com antecedência">
            {REMIND_DAYS.map((d) => (
              <option key={d} value={d}>
                lembrar {d} dias antes
              </option>
            ))}
          </select>
        )}
      </div>
      {exp && <p className="faint small">Há um prazo vinculado em Prazos; ele acompanha esta data.</p>}
    </div>
  );
}
