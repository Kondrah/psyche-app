import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  Clock,
  Download,
  FolderInput,
  History,
  ImagePlus,
  Layers,
  Link2,
  ListTodo,
  MoreHorizontal,
  Pin,
  Smile,
  Star,
  Tags as TagsIcon,
  Trash2,
  FileOutput,
  Shapes,
} from "lucide-react";
import { AREAS, areaByKind, KIND_LABEL, TREASURE_TYPE_LABEL } from "../../config/areas";
import { listCategories } from "../../db/repositories/categories";
import { convertItem, deleteItem, discardIfUntouched, getItem, ItemPatch, markOpened, setArchived, updateItem } from "../../db/repositories/items";
import { syncLinkRelations, linkEntities } from "../../db/repositories/relations";
import { createTask } from "../../db/repositories/tasks";
import { tagsFor } from "../../db/repositories/tags";
import { useAutosave, statusLabel } from "../../hooks/useAutosave";
import { useQuery } from "../../hooks/useQuery";
import { formatDateTime, today } from "../../lib/dates";
import { normalizeUrl } from "../../lib/util";
import { native } from "../../services/native";
import { buildMarkdownFiles } from "../../services/exporter";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { Item, ItemKind, TREASURE_TYPES } from "../../types/models";
import { PageFrame } from "../../components/layout/PageFrame";
import { Cover } from "../../components/page/Cover";
import { IconPicker } from "../../components/page/IconPicker";
import { TagEditor } from "../../components/page/TagEditor";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { RelationsPanel } from "../../components/relations/RelationsPanel";
import { useMenu } from "../../components/ui/Menu";
import { ErrorBox, Loading } from "../../components/ui/States";
import { AreaIcon } from "../../components/ui/Icon";
import { AttachmentView } from "./AttachmentView";
import { KnowledgeFields } from "../knowledge/KnowledgeFields";
import { NotePage } from "../notes/NotePage";

const leaving = new Map<string, number>();

export function ItemPage() {
  const { id = "" } = useParams();
  // Ao sair de uma página recém-criada e vazia, ela é descartada. O atraso deixa o autosave terminar
  // e não confunde a remontagem do StrictMode (em desenvolvimento) com uma saída.
  useEffect(() => {
    if (!id) return;
    window.clearTimeout(leaving.get(id));
    leaving.delete(id);
    return () => {
      leaving.set(
        id,
        window.setTimeout(() => {
          leaving.delete(id);
          discardIfUntouched(id).catch(() => undefined);
        }, 800),
      );
    };
  }, [id]);
  const { data: item, loading, error, reload } = useQuery(() => getItem(id), [id]);

  useEffect(() => {
    if (id) markOpened(id).catch(() => {});
  }, [id]);

  if (loading && !item) return <PageFrame crumbs={[{ label: "…" }]}><div className="page-body"><Loading /></div></PageFrame>;
  if (error) return <PageFrame crumbs={[{ label: "Erro" }]}><div className="page-body"><ErrorBox error={error} onRetry={reload} /></div></PageFrame>;
  if (!item)
    return (
      <PageFrame crumbs={[{ label: "Página não encontrada" }]}>
        <div className="page-body">
          <ErrorBox error="Esta página não existe mais (pode ter sido excluída)." />
        </div>
      </PageFrame>
    );
  // Anotações têm editor próprio (página de caderno); as demais áreas usam o editor geral.
  if (item.kind === "note") return <NotePage key={item.id} initial={item} onKindChange={reload} />;
  return <ItemEditor key={item.id} initial={item} />;
}

function ItemEditor({ initial }: { initial: Item }) {
  const navigate = useNavigate();
  const { fail, confirm, toast } = useFeedback();
  const { newDeadline } = useOpener();
  const [item, setItem] = useState(initial);
  const [iconPicker, setIconPicker] = useState(false);
  const [openMenu, menu] = useMenu();
  const area = areaByKind(item.kind);
  const ref = { type: "item" as const, id: item.id };

  const { schedule, flush, status } = useAutosave<ItemPatch>(async (patch) => {
    await updateItem(item.id, patch);
    if (patch.content !== undefined) await syncLinkRelations(item.id, patch.content);
  });

  const { data: categories = [] } = useQuery(() => listCategories(item.kind), [item.kind], ["categories"]);

  const change = (patch: ItemPatch, immediate = false) => {
    setItem((i) => ({ ...i, ...patch }));
    schedule(patch);
    if (immediate) void flush();
  };

  const toggleArchive = async () => {
    await flush();
    await setArchived(item.id, !item.archivedAt).catch(fail);
    setItem((i) => ({ ...i, archivedAt: i.archivedAt ? null : new Date().toISOString() }));
    const wasArchived = !!item.archivedAt;
    toast(wasArchived ? "Restaurado do arquivo." : "Arquivado.", "ok", {
      label: "Desfazer",
      run: () =>
        setArchived(item.id, wasArchived).then(() => setItem((i) => ({ ...i, archivedAt: wasArchived ? new Date().toISOString() : null })), fail),
    });
  };

  const moveTo = async (kind: ItemKind) => {
    await flush();
    await convertItem(item.id, kind).catch(fail);
    setItem((i) => ({ ...i, kind, categoryId: null }));
    toast(`Movido para ${KIND_LABEL[kind]}. Conteúdo, tags e relações preservados.`, "ok");
  };

  const remove = async () => {
    const ok = await confirm({
      title: "Excluir definitivamente?",
      body: `“${item.title || "Sem título"}” e suas relações serão excluídos. ${item.attachmentId ? "O arquivo importado também será apagado. " : ""}Prefira arquivar se quiser apenas tirar da vista.`,
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    try {
      const stored = await deleteItem(item.id);
      if (stored) await native.deleteAttachment(stored).catch(() => {});
      toast("Excluído.");
      navigate(area.path);
    } catch (e) {
      fail(e, "Não foi possível excluir");
    }
  };

  const exportOne = async () => {
    await flush();
    const fresh = (await getItem(item.id))!;
    const [file] = buildMarkdownFiles([fresh], categories, new Map([[item.id, await tagsFor(ref)]]));
    const saved = await native.saveTextFile(`${file.name}.md`, file.content, "Markdown", "md").catch(fail);
    if (saved) toast("Markdown exportado.", "ok");
  };

  const newRelatedTask = async () => {
    const t = await createTask({ title: `Tarefa: ${item.title || "Sem título"}`, dueDate: today() });
    await linkEntities({ type: "task", id: t.id }, ref);
    toast("Tarefa criada para hoje e relacionada a esta página.", "ok");
  };

  const menuEntries = () => [
    { label: item.favorite ? "Remover dos favoritos" : "Favoritar", icon: Star, onSelect: () => change({ favorite: !item.favorite }, true) },
    { label: item.pinned ? "Desafixar" : "Fixar no topo", icon: Pin, onSelect: () => change({ pinned: !item.pinned }, true) },
    "sep" as const,
    {
      label: "Converter em documento",
      icon: FileOutput,
      hidden: item.kind !== "note",
      onSelect: () => moveTo("document"),
    },
    ...AREAS.filter((a) => a.kind && a.kind !== item.kind && !(item.kind === "note" && a.kind === "document")).map((a) => ({
      label: `Mover para ${a.label}`,
      icon: FolderInput,
      onSelect: () => moveTo(a.kind!),
    })),
    "sep" as const,
    { label: "Nova tarefa relacionada", icon: ListTodo, onSelect: () => newRelatedTask().catch(fail) },
    { label: "Novo prazo relacionado", icon: CalendarClock, onSelect: () => newDeadline({ relateTo: ref }) },
    { label: "Exportar como Markdown", icon: Download, onSelect: () => exportOne().catch(fail) },
    "sep" as const,
    { label: item.archivedAt ? "Desarquivar" : "Arquivar", icon: item.archivedAt ? ArchiveRestore : Archive, onSelect: toggleArchive },
    { label: "Excluir", icon: Trash2, danger: true, onSelect: remove },
  ];

  return (
    <PageFrame
      crumbs={[
        { label: area.label, to: area.path, icon: <AreaIcon name={area.icon} size={15} /> },
        { label: item.title || "Sem título" },
      ]}
      status={<span key={status} className={`save-status ${status === "error" ? "error" : status === "saved" ? "ink" : ""}`}>{item.archivedAt ? "Arquivado · " : ""}{statusLabel(status)}</span>}
      actions={
        <>
          <button className={`icon-btn ${item.favorite ? "on" : ""}`} title={item.favorite ? "Remover dos favoritos" : "Favoritar"} onClick={() => change({ favorite: !item.favorite }, true)}>
            <Star fill={item.favorite ? "currentColor" : "none"} />
          </button>
          <button className="icon-btn" title="Mais ações" onClick={(e) => openMenu(e, menuEntries())}>
            <MoreHorizontal />
          </button>
          {menu}
        </>
      }
    >
      <article className="page" data-kind={item.kind} onContextMenu={(e) => (e.target as HTMLElement).closest(".prose") ? undefined : openMenu(e, menuEntries())}>
        <Cover
          value={item.cover}
          position={item.coverPosition}
          addTrigger={false}
          onChange={(cover) => change({ cover }, true)}
          onPosition={(coverPosition) => change({ coverPosition }, true)}
        />
        <div className="page-body">
          {item.icon && (
            <button className="page-icon" style={item.cover ? undefined : { marginTop: 24 }} onClick={() => setIconPicker(true)} title="Trocar ícone">
              {item.icon}
            </button>
          )}
          <div className={`page-head-tools ${item.icon || item.cover ? "after-icon" : ""}`}>
            {!item.icon && (
              <button className="btn ghost small" onClick={() => setIconPicker(true)}>
                <Smile /> Adicionar ícone
              </button>
            )}
            {!item.cover && (
              <button className="btn ghost small" onClick={() => change({ cover: area.cover ? `builtin:${area.cover}` : "builtin:inicio" }, true)}>
                <ImagePlus /> Adicionar capa
              </button>
            )}
          </div>
          <TitleInput value={item.title} onChange={(title) => change({ title })} />

          <div className="meta">
            <div className="meta-label">
              <Clock /> Criado
            </div>
            <div className="meta-value strong">{formatDateTime(item.createdAt)}</div>
            <div className="meta-label">
              <History /> Modificado
            </div>
            <div className="meta-value">{formatDateTime(item.updatedAt)}</div>
            <div className="meta-label">
              <Layers /> {item.kind === "knowledge" ? "Área" : "Categoria"}
            </div>
            <div className="meta-value">
              <select
                className="select"
                style={{ width: "auto", minWidth: 180, height: 28, padding: "0 28px 0 8px", background: "transparent", borderColor: "transparent" }}
                value={item.categoryId ?? ""}
                onChange={(e) => change({ categoryId: e.target.value || null }, true)}
              >
                <option value="">{item.kind === "knowledge" ? "Sem área" : "Sem categoria"}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {item.kind === "treasure" && (
              <>
                <div className="meta-label">
                  <Shapes /> Tipo
                </div>
                <div className="meta-value">
                  <select
                    className="select"
                    style={{ width: "auto", minWidth: 180, height: 28, padding: "0 28px 0 8px", background: "transparent", borderColor: "transparent" }}
                    value={item.subtype ?? "text"}
                    onChange={(e) => change({ subtype: e.target.value }, true)}
                  >
                    {TREASURE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {TREASURE_TYPE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
            {(item.kind === "treasure" || item.kind === "document" || item.url) && (
              <>
                <div className="meta-label">
                  <Link2 /> URL
                </div>
                <div className="meta-value">
                  <UrlField value={item.url} onChange={(url) => change({ url }, true)} />
                </div>
              </>
            )}
            <div className="meta-label">
              <TagsIcon /> Tags
            </div>
            <TagEditor entity={ref} />
          </div>

          {item.kind === "knowledge" && <KnowledgeFields item={item} />}

          {(item.kind === "treasure" || item.kind === "document") && (
            <textarea
              className="textarea"
              style={{ minHeight: 56, marginBottom: 12 }}
              placeholder="Descrição curta (aparece nas listas e na busca)"
              value={item.description}
              onChange={(e) => change({ description: e.target.value })}
            />
          )}

          {item.attachmentId && <AttachmentView attachmentId={item.attachmentId} />}

          <hr className="divider" />
          <MarkdownEditor docKey={item.id} selfId={item.id} initial={initial.content} onChange={(content) => change({ content })} />
          <RelationsPanel entity={ref} text={item.content} />
        </div>
      </article>
      {iconPicker && <IconPicker onPick={(icon) => change({ icon }, true)} onClose={() => setIconPicker(false)} />}
    </PageFrame>
  );
}

function TitleInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      className="page-title"
      rows={1}
      placeholder="Sem título"
      value={value}
      maxLength={300}
      autoFocus={!value}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ""))}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          (document.querySelector(".prose") as HTMLElement | null)?.focus();
        }
      }}
    />
  );
}

function UrlField({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [text, setText] = useState(value ?? "");
  const [err, setErr] = useState(false);
  const commit = () => {
    try {
      const url = normalizeUrl(text);
      setErr(false);
      if (url !== value) onChange(url);
      if (url) setText(url);
    } catch {
      setErr(true);
    }
  };
  return (
    <input
      className="input bare"
      style={{ color: err ? "var(--c-danger)" : undefined }}
      placeholder="Empty"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
      title={err ? "URL inválida" : undefined}
    />
  );
}
