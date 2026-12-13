import { useEffect, useState } from "react";
import { AlertTriangle, Check, FileUp } from "lucide-react";
import { listCategories } from "../../db/repositories/categories";
import { DuplicateHit, findDuplicates, Folder, getDocument, registerDocument, saveExtraction } from "../../db/repositories/documents";
import { addTag } from "../../db/repositories/tags";
import { useQuery } from "../../hooks/useQuery";
import { groupOf, GROUP_LABEL, isExtractable } from "../../lib/filetypes";
import { DocumentImport, native } from "../../services/native";
import { extractText } from "../../services/documents/extract";
import { useFeedback } from "../../state/feedback";
import { Modal } from "../../components/ui/Modal";
import { formatSize } from "../item/AttachmentView";
import { folderOptions } from "./folders";

interface Row {
  file: DocumentImport;
  title: string;
  include: boolean;
  dups: DuplicateHit[];
}

/**
 * Importação de documentos em etapas: o Rust copia os arquivos e calcula o SHA-256; aqui o
 * usuário revisa tipo, duplicatas, título, pasta, categoria e tags. Arquivos deixados de fora têm
 * a cópia removida, para não sobrar lixo na pasta do app. O original nunca é modificado.
 */
export function ImportDocuments({
  files,
  folders,
  defaultFolder,
  onClose,
  onDone,
}: {
  /** Arquivos já copiados pelo Rust (o diálogo do sistema é aberto por quem chama, no clique). */
  files: DocumentImport[];
  folders: Folder[];
  defaultFolder: string | null;
  onClose: () => void;
  onDone: (ids: string[]) => void;
}) {
  const { fail, toast } = useFeedback();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [folderId, setFolderId] = useState<string | null>(defaultFolder);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const { data: categories = [] } = useQuery(() => listCategories("document"), [], ["categories"]);

  // Só leitura do banco aqui: o efeito pode rodar duas vezes (StrictMode) sem efeitos colaterais.
  useEffect(() => {
    (async () => {
      const out: Row[] = [];
      for (const f of files) {
        const dups = await findDuplicates(f);
        out.push({ file: f, title: f.originalName.replace(/\.[^.]+$/, ""), include: dups.length === 0, dups });
      }
      // Duplicatas dentro da mesma seleção.
      const seen = new Set<string>();
      for (const r of out) {
        if (seen.has(r.file.sha256)) {
          r.include = false;
          r.dups.push({ itemId: "", title: "outro arquivo desta seleção", reason: "conteúdo idêntico" });
        }
        seen.add(r.file.sha256);
      }
      setRows(out);
    })().catch((e) => fail(e, "Falha ao verificar duplicatas"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  const cancel = async () => {
    // Nada foi registrado: remove todas as cópias feitas pelo Rust.
    for (const f of files) await native.deleteAttachment(f.storedPath).catch(() => undefined);
    onClose();
  };

  const confirm = async () => {
    if (!rows) return;
    setBusy(true);
    const ids: string[] = [];
    try {
      const tagList = tags.split(",").map((t) => t.trim()).filter(Boolean);
      for (const [i, r] of rows.entries()) {
        if (!r.include) {
          await native.deleteAttachment(r.file.storedPath).catch(() => undefined);
          continue;
        }
        setProgress(`Registrando ${i + 1}/${rows.length}: ${r.file.originalName}`);
        const id = await registerDocument(r.file, { title: r.title, folderId, categoryId });
        ids.push(id);
        for (const t of tagList) await addTag({ type: "item", id }, t);
      }
      // Extração de texto depois do registro: uma falha aqui não perde o documento.
      let indexed = 0;
      for (const [i, id] of ids.entries()) {
        const r = rows.filter((x) => x.include)[i];
        if (!isExtractable(r.file.extension)) continue;
        setProgress(`Extraindo texto ${i + 1}/${ids.length}: ${r.file.originalName}`);
        const doc = await getDocument(id);
        if (!doc?.file) continue;
        const res = await extractText(r.file.extension, await native.readStoredFile(r.file.storedPath));
        await saveExtraction(id, doc.file.attachmentId, res.status, res.text);
        if (res.status === "indexed") indexed++;
      }
      toast(`${ids.length} ${ids.length === 1 ? "documento importado" : "documentos importados"}${indexed ? `, ${indexed} com texto pesquisável` : ""}.`, "ok");
      onDone(ids);
    } catch (e) {
      fail(e, "A importação não foi concluída");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  if (!rows) return null;
  const selected = rows.filter((r) => r.include).length;

  return (
    <Modal
      title="Importar documentos"
      onClose={cancel}
      wide
      className="import-modal"
      footer={
        <>
          <span className="muted small" style={{ flex: 1 }}>
            {progress ?? `${selected} de ${rows.length} serão importados. Os arquivos originais não são alterados.`}
          </span>
          <button className="btn ghost" onClick={cancel} disabled={busy}>
            Cancelar
          </button>
          <button className="btn primary" onClick={confirm} disabled={busy || !selected}>
            <Check /> Importar {selected}
          </button>
        </>
      }
    >
      <div className="field-row">
        <div className="field">
          <label>Pasta</label>
          <select className="select" value={folderId ?? ""} onChange={(e) => setFolderId(e.target.value || null)}>
            <option value="">Sem pasta</option>
            {folderOptions(folders).map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Categoria</label>
          <select className="select" value={categoryId ?? ""} onChange={(e) => setCategoryId(e.target.value || null)}>
            <option value="">Sem categoria</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Tags (separadas por vírgula)</label>
          <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Ex.: faculdade, 2026" />
        </div>
      </div>
      <div className="review-scroll">
        <table className="ledger review">
          <thead>
            <tr>
              <th style={{ width: 30 }} />
              <th>Título no catálogo</th>
              <th style={{ width: 150 }}>Tipo</th>
              <th style={{ width: 90 }} className="num">
                Tamanho
              </th>
              <th style={{ width: 150 }}>Texto</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.file.storedPath} className={`static ${r.include ? "" : "excluded"} ${r.dups.length ? "dup-probable" : ""}`}>
                <td>
                  <input type="checkbox" checked={r.include} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, include: e.target.checked } : x)))} aria-label="Importar" />
                </td>
                <td>
                  <input className="input compact" value={r.title} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)))} />
                  <div className="row-notes">
                    <span>{r.file.originalName}</span>
                    {r.dups.map((d, k) => (
                      <span key={k} className="warn-text">
                        <AlertTriangle size={12} /> {d.reason}: {d.title}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="muted">
                  {GROUP_LABEL[groupOf(r.file.extension)]} <span className="faint">.{r.file.extension || "?"}</span>
                </td>
                <td className="num mono small">{formatSize(r.file.size)}</td>
                <td className="muted small">{isExtractable(r.file.extension) ? "será indexado" : "apenas armazenado"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        <FileUp size={12} /> Possíveis duplicatas (mesmo conteúdo, ou mesmo nome e tamanho) chegam desmarcadas. A extração de
        texto funciona para PDF com texto, DOCX, XLSX, CSV, TXT e Markdown. PDFs digitalizados ficam sem texto (não há OCR).
      </p>
    </Modal>
  );
}
