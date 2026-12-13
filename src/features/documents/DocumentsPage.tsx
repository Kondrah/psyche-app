import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Archive,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  FilePlus2,
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  Inbox,
  LayoutGrid,
  List,
  Pencil,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  MoreHorizontal,
} from "lucide-react";
import { areaByKey } from "../../config/areas";
import { listCategories } from "../../db/repositories/categories";
import {
  backfillFileRows,
  countByFolder,
  createFolder,
  deleteFolder,
  DocEntry,
  DocFilter,
  listDocuments,
  listFolders,
  moveFolder,
  recordIntegrity,
  renameFolder,
  setFolder,
} from "../../db/repositories/documents";
import { createItem, markOpened, updateItem } from "../../db/repositories/items";
import { listTags } from "../../db/repositories/tags";
import { getSetting, setSetting } from "../../db/repositories/settings";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, isoToLocalDate } from "../../lib/dates";
import { FileGroup, groupOf, GROUP_LABEL } from "../../lib/filetypes";
import { DocumentImport, fileUrl, native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { useMenu } from "../../components/ui/Menu";
import { Empty, Loading } from "../../components/ui/States";
import { formatSize } from "../item/AttachmentView";
import { DocDetails, TEXT_STATUS_LABEL } from "./DocDetails";
import { isPreviewable } from "../../lib/filetypes";
import { ImportDocuments } from "./ImportDocuments";
import { folderOptions, folderPath, withDescendants } from "./folders";

const DRAG = "application/x-psyche-doc";
type Place = { kind: "view"; view: NonNullable<DocFilter["view"]> } | { kind: "none" } | { kind: "folder"; id: string };
const GROUP_FILTERS: (FileGroup | "internal")[] = ["pdf", "word", "sheet", "text", "markdown", "image", "slides", "other", "internal"];
const EXT_OF: Record<string, string[]> = {
  pdf: ["pdf"],
  word: ["docx", "doc", "odt", "rtf"],
  sheet: ["xlsx", "xls", "ods", "csv", "tsv"],
  text: ["txt", "log", "json", "xml", "yml", "yaml", "ini", "html", "htm"],
  markdown: ["md", "markdown"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "tif", "tiff", "heic"],
  slides: ["pptx", "ppt", "odp", "key"],
};

/**
 * Documentos: um gerenciador de arquivos. Pastas no catálogo do app (os arquivos guardados não
 * mudam de lugar), lista ou grade, painel de detalhes, busca no texto extraído e verificação de
 * integridade.
 */
export function DocumentsPage() {
  const area = areaByKey("documentos")!;
  const navigate = useNavigate();
  const { fail, toast, prompt, confirm } = useFeedback();
  const [openMenu, menu] = useMenu();
  const [place, setPlace] = useState<Place>({ kind: "view", view: "all" });
  const [group, setGroup] = useState<FileGroup | "internal" | "">("");
  const [tagId, setTagId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [text, setText] = useState("");
  const [order, setOrder] = useState<NonNullable<DocFilter["order"]>>("modified");
  const [view, setView] = useState<"list" | "grid">("list");
  const [selected, setSelected] = useState<string | null>(null);
  const [importing, setImporting] = useState<DocumentImport[] | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    getSetting<"list" | "grid">("documents.view", "list").then(setView, () => undefined);
    backfillFileRows().catch(fail);
  }, [fail]);

  const { data: folders = [] } = useQuery(listFolders, [], ["documents", "items"]);
  const { data: counts = new Map() } = useQuery(countByFolder, [], ["documents", "items"]);
  const { data: tags = [] } = useQuery(listTags, [], ["tags"]);
  const { data: categories = [] } = useQuery(() => listCategories("document"), [], ["categories"]);
  const filter: DocFilter = {
    view: place.kind === "view" ? place.view : "all",
    folderId: place.kind === "none" ? "none" : undefined,
    folderIds: place.kind === "folder" ? withDescendants(folders, place.id) : undefined,
    extensions: group && group !== "internal" && group !== "other" ? EXT_OF[group] : undefined,
    internalOnly: group === "internal",
    tagId: tagId || undefined,
    categoryId: categoryId || undefined,
    text,
    order: place.kind === "view" && place.view === "recent" ? "opened" : order,
  };
  const q = useQuery(() => listDocuments(filter), [JSON.stringify(filter), folders.length], ["documents", "items", "tags"]);
  const docs = useMemo(() => (group === "other" ? (q.data ?? []).filter((d) => d.file && groupOf(d.file.extension) === "other") : (q.data ?? [])), [q.data, group]);
  const { data: missingCount = 0 } = useQuery(async () => (await listDocuments({ view: "missing" })).length, [], ["documents", "items"]);
  const sel = docs.find((d) => d.id === selected) ?? null;
  const total = [...counts.values()].reduce((a, b) => a + b, 0);

  const setViewMode = (v: "list" | "grid") => {
    setView(v);
    setSetting("documents.view", v).catch(() => undefined);
  };

  const open = (d: DocEntry) => {
    markOpened(d.id).catch(() => undefined);
    if (d.file && !d.file.missing) native.openAttachment(d.file.storedPath).catch((e) => fail(e, "Não foi possível abrir"));
    else navigate(`/item/${d.id}`);
  };

  // Duplo clique: vê no próprio app quando dá; o programa padrão continua no menu e no painel.
  const [previewRequest, setPreviewRequest] = useState(0);
  const primary = (d: DocEntry) => {
    if (d.file && !d.file.missing && isPreviewable(d.file.extension)) {
      markOpened(d.id).catch(() => undefined);
      setSelected(d.id);
      setPreviewRequest((n) => n + 1);
    } else open(d);
  };

  const pickFiles = async () => {
    try {
      const files = await native.importDocuments();
      if (files.length) setImporting(files);
    } catch (e) {
      fail(e, "Falha ao importar");
    }
  };

  const verify = async () => {
    setChecking(true);
    try {
      const all = (await listDocuments({})).concat(await listDocuments({ view: "archived" })).filter((d) => d.file);
      const res = await native.checkStoredFiles(all.map((d) => d.file!.storedPath));
      const byPath = new Map(res.map((r) => [r.storedPath, r.exists]));
      const missing = await recordIntegrity(all.map((d) => ({ attachmentId: d.file!.attachmentId, exists: byPath.get(d.file!.storedPath) ?? false })));
      toast(missing ? `${missing} ${missing === 1 ? "arquivo ausente" : "arquivos ausentes"}. Veja em “Ausentes”.` : `Todos os ${all.length} arquivos estão no lugar.`, missing ? "error" : "ok");
    } catch (e) {
      fail(e, "Falha na verificação");
    } finally {
      setChecking(false);
    }
  };

  const newFolder = async (parentId: string | null) => {
    const name = await prompt(parentId ? "Nova subpasta" : "Nova pasta", "", "Ex.: Faculdade");
    if (name) await createFolder(name, parentId).catch(fail);
  };

  const folderMenu = (e: React.MouseEvent, id: string, name: string) => {
    e.preventDefault();
    openMenu(e, [
      { label: "Nova subpasta", icon: FolderPlus, onSelect: () => newFolder(id) },
      {
        label: "Renomear",
        icon: Pencil,
        onSelect: async () => {
          const n = await prompt("Renomear pasta", name);
          if (n) await renameFolder(id, n).catch(fail);
        },
      },
      { label: "Mover para a raiz", icon: FolderInput, onSelect: () => moveFolder(id, null).catch(fail), hidden: !folders.find((f) => f.id === id)?.parentId },
      "sep",
      {
        label: "Excluir pasta",
        icon: Trash2,
        danger: true,
        onSelect: async () => {
          if (await confirm({ title: `Excluir a pasta “${name}”?`, body: "As subpastas também saem. Os documentos não são apagados: ficam em “Sem pasta”.", confirmLabel: "Excluir", danger: true })) {
            await deleteFolder(id).catch(fail);
            if (place.kind === "folder" && place.id === id) setPlace({ kind: "view", view: "all" });
          }
        },
      },
    ]);
  };

  const docMenu = (e: React.MouseEvent, d: DocEntry) => {
    e.preventDefault();
    openMenu(e, [
      { label: d.file ? "Abrir no programa padrão" : "Abrir", icon: ExternalLink, onSelect: () => open(d) },
      { label: "Anotações e página", icon: FilePlus2, onSelect: () => navigate(`/item/${d.id}`) },
      { label: "Mostrar na pasta do sistema", icon: FolderInput, onSelect: () => d.file && native.revealAttachment(d.file.storedPath).catch(fail), hidden: !d.file },
      { label: d.favorite ? "Remover dos favoritos" : "Favoritar", icon: Star, onSelect: () => updateItem(d.id, { favorite: !d.favorite }).catch(fail) },
      "sep",
      { label: "Sem pasta", icon: Inbox, onSelect: () => setFolder([d.id], null).catch(fail), hidden: !d.folderId },
      ...folderOptions(folders)
        .filter((o) => o.id !== d.folderId)
        .slice(0, 12)
        .map((o) => ({ label: `Mover para ${o.label.trim()}`, icon: FolderIcon, onSelect: () => setFolder([d.id], o.id).catch(fail) })),
    ]);
  };

  const dropOn = (folderId: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes(DRAG)) {
        e.preventDefault();
        e.currentTarget.classList.add("drop");
      }
    },
    onDragLeave: (e: React.DragEvent) => e.currentTarget.classList.remove("drop"),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.currentTarget.classList.remove("drop");
      const id = e.dataTransfer.getData(DRAG);
      if (id) setFolder([id], folderId).then(() => toast(folderId ? `Movido para ${folderPath(folders, folderId)}.` : "Movido para “Sem pasta”."), fail);
    },
  });

  const placeBtn = (p: Place, label: string, icon: React.ReactNode, count?: number, extra?: object) => {
    const on = JSON.stringify(p) === JSON.stringify(place);
    return (
      <button className={`pc ${on ? "on" : ""}`} onClick={() => (setPlace(p), setSelected(null))} {...extra}>
        <span className="pc-label">
          {icon} {label}
        </span>
        <span>{count || ""}</span>
      </button>
    );
  };

  const tree = (parent: string | null, depth: number): React.ReactNode =>
    folders
      .filter((f) => f.parentId === parent)
      .map((f) => {
        const kids = folders.some((x) => x.parentId === f.id);
        const isCollapsed = collapsed.has(f.id);
        const n = withDescendants(folders, f.id).reduce((a, id) => a + (counts.get(id) ?? 0), 0);
        return (
          <div key={f.id}>
            <div className="folder-row" style={{ paddingLeft: depth * 14 }} onContextMenu={(e) => folderMenu(e, f.id, f.name)}>
              <button
                className="folder-toggle"
                onClick={() => setCollapsed((s) => (s.has(f.id) ? (s.delete(f.id), new Set(s)) : new Set(s).add(f.id)))}
                style={{ visibility: kids ? "visible" : "hidden" }}
                aria-label={isCollapsed ? "Expandir" : "Recolher"}
              >
                {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              </button>
              {placeBtn({ kind: "folder", id: f.id }, f.name, <FolderIcon size={13} />, n, dropOn(f.id))}
            </div>
            {!isCollapsed && tree(f.id, depth + 1)}
          </div>
        );
      });

  const where =
    place.kind === "folder"
      ? folderPath(folders, place.id)
      : place.kind === "none"
        ? "Sem pasta"
        : { all: "Todos os documentos", recent: "Abertos recentemente", favorites: "Favoritos", archived: "Arquivados", missing: "Arquivos ausentes" }[place.view];

  return (
    <PageFrame
      crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} /> }]}
      actions={
        <>
          <button className="btn ghost small" onClick={verify} disabled={checking} title="Confere se todos os arquivos guardados ainda existem na pasta do app">
            <ShieldCheck /> {checking ? "Verificando…" : "Verificar arquivos"}
          </button>
          <button className="btn ghost small" onClick={() => createItem({ kind: "document" }).then((i) => navigate(`/item/${i.id}`), fail)}>
            <FilePlus2 /> Novo documento
          </button>
          <button className="btn small primary" onClick={pickFiles}>
            <Upload /> Importar arquivos
          </button>
          {menu}
        </>
      }
    >
      <div className="page">
        <AreaHeader
          area={area}
          wide
          meta={
            <>
              <div className="meta-label">
                <FolderIcon /> Acervo
              </div>
              <div className="meta-value">
                {total} {total === 1 ? "documento" : "documentos"} · {folders.length} {folders.length === 1 ? "pasta" : "pastas"}
              </div>
              <div className="meta-label">
                <ShieldCheck /> Arquivos
              </div>
              <div className="meta-value muted">Cópias guardadas na pasta do app; os originais nunca são alterados.</div>
            </>
          }
        >
          <div className={`docs-layout ${sel ? "with-details" : ""}`}>
            <aside className="prayer-cats docs-nav">
              {placeBtn({ kind: "view", view: "all" }, "Todos", <Inbox size={13} />, total)}
              {placeBtn({ kind: "view", view: "recent" }, "Recentes", <Clock size={13} />)}
              {placeBtn({ kind: "view", view: "favorites" }, "Favoritos", <Star size={13} />)}
              {placeBtn({ kind: "none" }, "Sem pasta", <Inbox size={13} />, counts.get(null), dropOn(null))}
              {placeBtn({ kind: "view", view: "archived" }, "Arquivados", <Archive size={13} />)}
              {missingCount > 0 && placeBtn({ kind: "view", view: "missing" }, "Ausentes", <AlertTriangle size={13} />, missingCount)}
              <div className="pc-sep" />
              <div className="docs-nav-head">
                Pastas
                <button className="icon-btn small" onClick={() => newFolder(null)} aria-label="Nova pasta" title="Nova pasta">
                  <FolderPlus />
                </button>
              </div>
              {folders.length === 0 && <p className="muted small">Crie pastas para organizar. Arraste documentos para cá.</p>}
              {tree(null, 0)}
            </aside>

            <section className="docs-main">
              <div className="filters">
                <label className="search-inline">
                  <Search />
                  <input placeholder="Buscar no nome e no texto dos arquivos" value={text} onChange={(e) => setText(e.target.value)} />
                </label>
                <select className="select compact" value={group} onChange={(e) => setGroup(e.target.value as typeof group)}>
                  <option value="">Todos os tipos</option>
                  {GROUP_FILTERS.map((g) => (
                    <option key={g} value={g}>
                      {g === "internal" ? "Escritos no app" : GROUP_LABEL[g]}
                    </option>
                  ))}
                </select>
                <select className="select compact" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Todas as categorias</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {tags.length > 0 && (
                  <select className="select compact" value={tagId} onChange={(e) => setTagId(e.target.value)}>
                    <option value="">Todas as tags</option>
                    {tags.map((t) => (
                      <option key={t.id} value={t.id}>
                        #{t.name}
                      </option>
                    ))}
                  </select>
                )}
                <span className="grow" />
                <select className="select compact" value={order} onChange={(e) => setOrder(e.target.value as typeof order)}>
                  <option value="modified">Modificados</option>
                  <option value="imported">Adicionados</option>
                  <option value="opened">Abertos</option>
                  <option value="name">Nome</option>
                  <option value="type">Tipo</option>
                  <option value="size">Tamanho</option>
                </select>
                <div className="seg">
                  <button className={view === "list" ? "on" : ""} onClick={() => setViewMode("list")} aria-label="Lista">
                    <List size={14} />
                  </button>
                  <button className={view === "grid" ? "on" : ""} onClick={() => setViewMode("grid")} aria-label="Grade">
                    <LayoutGrid size={14} />
                  </button>
                </div>
              </div>
              <div className="mini-head">
                {where} · {docs.length}
              </div>

              {q.loading && !q.data && <Loading />}
              {!q.loading && docs.length === 0 && (
                <Empty title={total === 0 ? "Nenhum documento ainda." : "Nada aqui."} vignette={total === 0 ? { cover: "documentos" } : undefined}>
                  {total === 0 && (
                    <>
                      <p className="muted small">Importe PDFs, documentos, planilhas e imagens. O texto de PDFs, DOCX, XLSX, CSV, TXT e Markdown entra na busca.</p>
                      <button className="btn" style={{ marginTop: 12 }} onClick={pickFiles}>
                        <Upload /> Importar arquivos
                      </button>
                    </>
                  )}
                </Empty>
              )}

              {docs.length > 0 && view === "list" && (
                <table className="ledger docs-table">
                  <thead>
                    <tr>
                      <th>Nome</th>
                      <th style={{ width: 130 }}>Tipo</th>
                      <th style={{ width: 80 }} className="num">
                        Tamanho
                      </th>
                      <th style={{ width: 90 }}>Modificado</th>
                      <th style={{ width: 150 }}>Pasta</th>
                      <th style={{ width: 36 }} aria-label="Ações" />
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map((d) => (
                      <tr
                        key={d.id}
                        className={d.id === selected ? "sel" : ""}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData(DRAG, d.id)}
                        onClick={() => setSelected(d.id)}
                        onDoubleClick={() => primary(d)}
                        onContextMenu={(e) => docMenu(e, d)}
                      >
                        <td>
                          <span className="doc-name">
                            <span className="ext-badge">{d.file ? d.file.extension || "?" : "doc"}</span>
                            <span className="doc-title">{d.title || d.file?.originalName || "Sem título"}</span>
                            {d.favorite && <Star size={11} className="fav-mark" />}
                            {d.file?.missing && <AlertTriangle size={12} className="warn-mark" aria-label="Arquivo ausente" />}
                            {d.file?.textStatus === "indexed" && (
                              <span className="faint small" title={TEXT_STATUS_LABEL.indexed}>
                                · texto
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="muted small">{d.file ? GROUP_LABEL[groupOf(d.file.extension)] : "Escrito no app"}</td>
                        <td className="num mono small">{d.file ? formatSize(d.file.size) : "—"}</td>
                        <td className="muted small">{formatShortDate(isoToLocalDate(d.updatedAt))}</td>
                        <td className="muted small">{d.folderId ? folderPath(folders, d.folderId) : "—"}</td>
                        <td className="row-more">
                          <button className="icon-btn small" aria-label={`Ações de ${d.title || d.file?.originalName || "documento"}`} onClick={(e) => docMenu(e, d)}>
                            <MoreHorizontal />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {docs.length > 0 && view === "grid" && (
                <div className="docs-grid">
                  {docs.map((d) => {
                    const img = d.file && groupOf(d.file.extension) === "image" && !d.file.missing ? fileUrl(d.file.storedPath) : null;
                    return (
                      <span key={d.id} className="card-wrap">
                      <button
                        className={`doc-card ${d.id === selected ? "sel" : ""}`}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData(DRAG, d.id)}
                        onClick={() => setSelected(d.id)}
                        onDoubleClick={() => primary(d)}
                        onContextMenu={(e) => docMenu(e, d)}
                      >
                        <span className="doc-thumb">{img ? <img src={img} alt="" loading="lazy" /> : <span className="ext-badge big">{d.file ? d.file.extension || "?" : "doc"}</span>}</span>
                        <span className="doc-card-title">{d.title || d.file?.originalName || "Sem título"}</span>
                        <span className="muted small">
                          {d.file ? formatSize(d.file.size) : "escrito no app"} · {formatShortDate(isoToLocalDate(d.updatedAt))}
                          {d.file?.missing ? " · ausente" : ""}
                        </span>
                      </button>
                      <button className="icon-btn small card-more" aria-label={`Ações de ${d.title || d.file?.originalName || "documento"}`} onClick={(e) => docMenu(e, d)}>
                        <MoreHorizontal />
                      </button>
                      </span>
                    );
                  })}
                </div>
              )}
              <p className="muted small" style={{ marginTop: 12 }}>
                Clique para ver os detalhes, clique duplo para visualizar, “⋯” ou botão direito para mais ações. Arraste para uma pasta para mover.
              </p>
            </section>

            {sel && <DocDetails key={sel.id} doc={sel} folders={folders} previewRequest={previewRequest} onClose={() => setSelected(null)} />}
          </div>
        </AreaHeader>
      </div>
      {importing && (
        <ImportDocuments
          files={importing}
          folders={folders}
          defaultFolder={place.kind === "folder" ? place.id : null}
          onClose={() => setImporting(null)}
          onDone={(ids) => {
            setImporting(null);
            if (ids.length === 1) setSelected(ids[0]);
          }}
        />
      )}
    </PageFrame>
  );
}
