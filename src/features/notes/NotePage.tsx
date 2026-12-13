import { usePrefs } from "../../state/prefs";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Archive,
  ArchiveRestore,
  Bookmark,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileOutput,
  FolderInput,
  History,
  Layers,
  ListTodo,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  NotebookText,
  Pin,
  Plus,
  Star,
  Tags as TagsIcon,
  Trash2,
  Type,
  Keyboard,
} from "lucide-react";
import { areaByKey, KIND_LABEL } from "../../config/areas";
import { listCategories } from "../../db/repositories/categories";
import { convertItem, deleteItem, getItem, ItemPatch, setArchived } from "../../db/repositories/items";
import { createPage, listNotebooks, pageContext, savePageEdits, setBookmark, Version } from "../../db/repositories/notebooks";
import { linkEntities } from "../../db/repositories/relations";
import { getSetting, setSetting } from "../../db/repositories/settings";
import { createTask } from "../../db/repositories/tasks";
import { tagsFor } from "../../db/repositories/tags";
import { statusLabel, useAutosave } from "../../hooks/useAutosave";
import { useQuery } from "../../hooks/useQuery";
import { formatDateTime, today } from "../../lib/dates";
import { outline, wordCount } from "../../lib/text";
import { buildMarkdownFiles } from "../../services/exporter";
import { native } from "../../services/native";
import { useFeedback } from "../../state/feedback";
import { useOpener } from "../../state/opener";
import { Item, ItemKind } from "../../types/models";
import { PageFrame } from "../../components/layout/PageFrame";
import { Cover } from "../../components/page/Cover";
import { TagEditor } from "../../components/page/TagEditor";
import { MarkdownEditor } from "../../components/editor/MarkdownEditor";
import { addExcerpt } from "../../db/repositories/florilegium";
import { RelationsPanel } from "../../components/relations/RelationsPanel";
import { AreaIcon } from "../../components/ui/Icon";
import { MenuEntry, useMenu } from "../../components/ui/Menu";
import { HistoryDialog } from "./HistoryDialog";
import { notebookPath } from "./shared";

const CLEAN_KEY = "notes.cleanMode";

/**
 * Uma página de caderno. Escreve-se em serifada, com cabeço (caderno e número), fólio no pé e
 * folhear para a página anterior ou seguinte. Dois modos: com ferramentas (metadados, barra de
 * formatação, relações) ou escrita limpa (só o texto; Esc volta).
 */
/** Sentido do último folhear (anterior/seguinte), lido pela página que monta em seguida. */
let turning: "prev" | "next" | null = null;

export function NotePage({ initial, onKindChange }: { initial: Item; onKindChange: () => void }) {
  const { prefs, update } = usePrefs();
  const area = areaByKey("anotacoes")!;
  const navigate = useNavigate();
  const { fail, confirm, toast } = useFeedback();
  const { newDeadline } = useOpener();
  const [openMenu, menu] = useMenu();
  const [item, setItem] = useState(initial);
  const [rev, setRev] = useState(0);
  const [history, setHistory] = useState(false);
  const [clean, setClean] = useState(false);
  const { data: typewriter = false, reload: reloadTypewriter } = useQuery(() => getSetting<boolean>("notes.typewriter", false), [], ["settings"]);
  const ref = { type: "item" as const, id: item.id };

  // Folhear: a página nova entra pelo lado de onde se veio (só na montagem).
  const [turnIn] = useState(() => {
    const t = turning;
    turning = null;
    return t;
  });
  const { schedule, flush, status } = useAutosave<ItemPatch>((patch) => savePageEdits(item.id, patch));
  const { data: ctx } = useQuery(() => pageContext(item.id), [item.id], ["items"]);
  const { data: notebooks = [] } = useQuery(() => listNotebooks(), [], ["categories", "items"]);
  const notebookName = item.categoryId ? (notebooks.find((n) => n.id === item.categoryId)?.name ?? "Caderno arquivado") : "Folhas soltas";
  const bookmark = ctx?.page.bookmark ?? null;
  const words = wordCount(item.content);
  const heads = outline(item.content);

  const change = (patch: ItemPatch, immediate = false) => {
    setItem((i) => ({ ...i, ...patch }));
    schedule(patch);
    if (immediate) void flush();
  };

  // Modo de escrita lembrado entre sessões.
  useEffect(() => {
    getSetting<boolean>(CLEAN_KEY, false).then(setClean, () => undefined);
  }, []);
  const toggleClean = (value = !clean) => {
    setClean(value);
    setSetting(CLEAN_KEY, value).catch(() => undefined);
  };
  useEffect(() => {
    document.body.classList.toggle("writing-clean", clean);
    return () => document.body.classList.remove("writing-clean");
  }, [clean]);

  const goTo = async (id: string | undefined) => {
    if (!id) return;
    await flush();
    turning = id === ctx?.prev?.id ? "prev" : "next";
    navigate(`/item/${id}`);
  };

  const newPageAfter = async () => {
    await flush();
    const p = await createPage(item.categoryId, { after: item.id }).catch(fail);
    if (p) navigate(`/item/${p.id}`);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (history || document.querySelector(".overlay")) return;
      if (e.key === "Escape" && clean) toggleClean(false);
      else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleClean();
      } else if (e.ctrlKey && e.key === "PageUp") {
        e.preventDefault();
        void goTo(ctx?.prev?.id);
      } else if (e.ctrlKey && e.key === "PageDown") {
        e.preventDefault();
        void goTo(ctx?.next?.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const toggleBookmark = () =>
    setBookmark(item.id, bookmark === null ? "" : null).then(() => toast(bookmark === null ? "Marcador posto nesta página." : "Marcador retirado."), fail);

  const toggleArchive = async () => {
    await flush();
    await setArchived(item.id, !item.archivedAt).catch(fail);
    setItem((i) => ({ ...i, archivedAt: i.archivedAt ? null : new Date().toISOString() }));
    const wasArchived = !!item.archivedAt;
    toast(wasArchived ? "Página de volta ao seu lugar no caderno." : "Página arquivada.", "ok", {
      label: "Desfazer",
      run: () =>
        setArchived(item.id, wasArchived).then(() => setItem((i) => ({ ...i, archivedAt: wasArchived ? new Date().toISOString() : null })), fail),
    });
  };

  const moveToArea = async (kind: ItemKind) => {
    await flush();
    await convertItem(item.id, kind).catch(fail);
    toast(`Movida para ${KIND_LABEL[kind]}. Conteúdo, tags e relações preservados.`, "ok");
    onKindChange();
  };

  const remove = async () => {
    const ok = await confirm({
      title: "Excluir a página definitivamente?",
      body: `“${item.title || "Sem título"}”, suas relações e seu histórico serão excluídos. Prefira arquivar se quiser só tirá-la do caderno.`,
      confirmLabel: "Excluir",
      danger: true,
    });
    if (!ok) return;
    try {
      const stored = await deleteItem(item.id);
      if (stored) await native.deleteAttachment(stored).catch(() => {});
      toast("Página excluída.");
      navigate(notebookPath(item.categoryId));
    } catch (e) {
      fail(e, "Não foi possível excluir");
    }
  };

  const exportOne = async () => {
    await flush();
    const fresh = (await getItem(item.id))!;
    const [file] = buildMarkdownFiles([fresh], await listCategories("note"), new Map([[item.id, await tagsFor(ref)]]));
    const saved = await native.saveTextFile(`${file.name}.md`, file.content, "Markdown", "md").catch(fail);
    if (saved) toast("Markdown exportado.", "ok");
  };

  const newRelatedTask = async () => {
    const t = await createTask({ title: `Tarefa: ${item.title || "Sem título"}`, dueDate: today() });
    await linkEntities({ type: "task", id: t.id }, ref);
    toast("Tarefa criada para hoje e relacionada a esta página.", "ok");
  };

  const onRestored = (v: Version) => {
    setItem((i) => ({ ...i, title: v.title, content: v.content, updatedAt: new Date().toISOString() }));
    setRev((r) => r + 1);
  };

  const menuEntries = (): MenuEntry[] => [
    { label: "Nova página depois desta", icon: Plus, onSelect: () => void newPageAfter() },
    { label: "Histórico de versões", icon: History, onSelect: () => setHistory(true) },
    { label: item.pinned ? "Desafixar do índice" : "Fixar no alto do índice", icon: Pin, onSelect: () => change({ pinned: !item.pinned }, true) },
    "sep",
    ...[...notebooks.filter((n) => n.id !== item.categoryId).map((n) => ({ id: n.id as string | null, name: n.name })), ...(item.categoryId ? [{ id: null, name: "Folhas soltas" }] : [])].map(
      (n): MenuEntry => ({ label: `Mover para ${n.name}`, icon: FolderInput, onSelect: () => change({ categoryId: n.id }, true) }),
    ),
    "sep",
    { label: "Converter em documento", icon: FileOutput, onSelect: () => moveToArea("document") },
    { label: "Mover para Conhecimento", icon: FolderInput, onSelect: () => moveToArea("knowledge") },
    "sep",
    { label: "Nova tarefa relacionada", icon: ListTodo, onSelect: () => newRelatedTask().catch(fail) },
    { label: "Novo prazo relacionado", icon: CalendarClock, onSelect: () => newDeadline({ relateTo: ref }) },
    { label: "Exportar como Markdown", icon: Download, onSelect: () => exportOne().catch(fail) },
    "sep",
    { label: item.archivedAt ? "Desarquivar" : "Arquivar página", icon: item.archivedAt ? ArchiveRestore : Archive, onSelect: toggleArchive },
    { label: "Excluir", icon: Trash2, danger: true, onSelect: remove },
  ];

  const number = ctx?.page.number ?? 0;
  const folio = ctx?.page.folio ?? "";

  return (
    <PageFrame
      crumbs={[
        { label: area.label, to: "/anotacoes", icon: <AreaIcon name={area.icon} size={15} /> },
        { label: notebookName, to: notebookPath(item.categoryId) },
        { label: number ? `p. ${folio}` : item.archivedAt ? "arquivada" : "…" },
      ]}
      status={<span key={status} className={`save-status ${status === "error" ? "error" : status === "saved" ? "ink" : ""}`}>{item.archivedAt ? "Arquivada · " : ""}{statusLabel(status)}</span>}
      actions={
        <>
          <button
            className={`icon-btn ${typewriter ? "on" : ""}`}
            title={typewriter ? "Desligar a máquina de escrever" : "Máquina de escrever: a linha atual fica no meio da tela"}
            aria-pressed={typewriter}
            onClick={() => setSetting("notes.typewriter", !typewriter).then(reloadTypewriter, fail)}
          >
            <Keyboard />
          </button>
          <button className={`icon-btn ${clean ? "on" : ""}`} title={clean ? "Mostrar ferramentas (Esc)" : "Escrita limpa (Ctrl+Shift+F)"} onClick={() => toggleClean()}>
            {clean ? <Minimize2 /> : <Maximize2 />}
          </button>
          <button className={`icon-btn ${bookmark !== null ? "on accent" : ""}`} title={bookmark !== null ? "Tirar marcador" : "Pôr marcador"} onClick={toggleBookmark}>
            <Bookmark fill={bookmark !== null ? "currentColor" : "none"} />
          </button>
          <button className={`icon-btn ${item.favorite ? "on" : ""}`} title={item.favorite ? "Remover das favoritas" : "Favoritar"} onClick={() => change({ favorite: !item.favorite }, true)}>
            <Star fill={item.favorite ? "currentColor" : "none"} />
          </button>
          <button className="icon-btn" title="Histórico de versões" onClick={() => setHistory(true)}>
            <History />
          </button>
          <button className="icon-btn" title="Mais ações" onClick={(e) => openMenu(e, menuEntries())}>
            <MoreHorizontal />
          </button>
          {menu}
        </>
      }
    >
      {!clean && heads.length >= 2 && (
        <nav className="nb-outline" aria-label="Sumário da página">
          <div className="nb-outline-head">Sumário</div>
          {heads.map((h, i) => (
            <button
              key={i}
              className={`lvl-${h.level}`}
              onClick={() => document.querySelectorAll(".notebook-page .prose :is(h1, h2, h3)")[i]?.scrollIntoView({ behavior: "smooth", block: "start" })}
            >
              {h.text}
            </button>
          ))}
        </nav>
      )}
      <article className={`page notebook-page ${clean ? "clean" : ""}`} data-kind="note">
        {item.cover && !clean && (
          <Cover value={item.cover} position={item.coverPosition} addTrigger={false} onChange={(cover) => change({ cover }, true)} onPosition={(coverPosition) => change({ coverPosition }, true)} />
        )}
        <div className={`page-body nb-sheet ${turnIn ? `turn-${turnIn}` : ""}`}>
          <div className="nb-running-head">
            <Link to={notebookPath(item.categoryId)} className="nb-running-name">
              {notebookName}
            </Link>
            {bookmark !== null && (
              <span className="nb-ribbon" title="Marcador">
                <Bookmark size={12} fill="currentColor" />
                {bookmark && <span>{bookmark}</span>}
              </span>
            )}
            <span className="nb-running-num">{number ? `${folio} / ${ctx?.total}` : ""}</span>
          </div>

          {item.archivedAt && (
            <div className="callout-soft nb-archived">
              Página arquivada: fora do índice e da numeração.
              <button className="btn small ghost" onClick={toggleArchive}>
                <ArchiveRestore /> Restaurar
              </button>
            </div>
          )}

          <SerifTitle value={item.title} icon={item.icon} onChange={(title) => change({ title })} />

          {!clean && (
            <button className="nb-meta-toggle" aria-expanded={prefs.noteMetaOpen} onClick={() => update({ noteMetaOpen: !prefs.noteMetaOpen })}>
              <ChevronRight size={13} className={prefs.noteMetaOpen ? "open" : ""} />
              <span>
                {words} {words === 1 ? "palavra" : "palavras"} · ~{Math.max(1, Math.round(words / 200))} min de leitura · modificada {formatDateTime(item.updatedAt)}
              </span>
            </button>
          )}
          {!clean && prefs.noteMetaOpen && (
            <div className="meta nb-meta">
              <div className="meta-label">
                <NotebookText /> Caderno
              </div>
              <div className="meta-value">
                <select className="select bare-select" value={item.categoryId ?? ""} onChange={(e) => change({ categoryId: e.target.value || null }, true)}>
                  <option value="">Folhas soltas</option>
                  {notebooks.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
                  {item.categoryId && !notebooks.some((n) => n.id === item.categoryId) && <option value={item.categoryId}>{notebookName}</option>}
                </select>
              </div>
              <div className="meta-label">
                <Clock /> Escrita
              </div>
              <div className="meta-value muted">
                criada {formatDateTime(item.createdAt)} · modificada {formatDateTime(item.updatedAt)}
              </div>
              <div className="meta-label">
                <Type /> Extensão
              </div>
              <div className="meta-value muted">
                {words} {words === 1 ? "palavra" : "palavras"} · ~{Math.max(1, Math.round(words / 200))} min de leitura
              </div>
              <div className="meta-label">
                <Bookmark /> Marcador
              </div>
              <div className="meta-value">
                {bookmark === null ? (
                  <button className="btn small ghost" onClick={toggleBookmark}>
                    Pôr marcador
                  </button>
                ) : (
                  <BookmarkLabel value={bookmark} onCommit={(v) => setBookmark(item.id, v).catch(fail)} />
                )}
              </div>
              <div className="meta-label">
                <TagsIcon /> Tags
              </div>
              <TagEditor entity={ref} />
              <div className="meta-label">
                <Layers /> Área
              </div>
              <div className="meta-value muted">{KIND_LABEL.note}</div>
            </div>
          )}

          <hr className="divider nb-rule" />
          <MarkdownEditor
            key={rev}
            docKey={`${item.id}:${rev}`}
            selfId={item.id}
            toolbar={!clean}
            typewriter={typewriter}
            initial={item.content}
            placeholder="Escreva… use [[ para ligar a outra página."
            onChange={(content) => change({ content })}
            onExcerpt={async (text) => {
              if (!text.trim()) return toast("Selecione um trecho da página para guardar no Florilégio.", "info");
              try {
                await flush();
                await addExcerpt(item.id, text);
                toast("Trecho guardado no Florilégio.", "ok", { label: "Ver", run: () => navigate("/anotacoes/florilegio") });
              } catch (e) {
                fail(e);
              }
            }}
          />

          <footer className="nb-foot">
            {number > 0 && <div className="nb-folio">— {folio} —</div>}
            <nav className="nb-pager" aria-label="Folhear">
              {ctx?.prev ? (
                <button className="nb-turn" onClick={() => goTo(ctx.prev!.id)} title="Página anterior (Ctrl+PageUp)">
                  <ChevronLeft size={15} />
                  <span>
                    <span className="nb-turn-num">p. {ctx.prev.folio}</span> {ctx.prev.title || "Sem título"}
                  </span>
                </button>
              ) : (
                <span />
              )}
              {ctx?.next ? (
                <button className="nb-turn next" onClick={() => goTo(ctx.next!.id)} title="Página seguinte (Ctrl+PageDown)">
                  <span>
                    <span className="nb-turn-num">p. {ctx.next.folio}</span> {ctx.next.title || "Sem título"}
                  </span>
                  <ChevronRight size={15} />
                </button>
              ) : (
                !item.archivedAt && (
                  <button className="nb-turn next" onClick={newPageAfter} title="Nova página no fim do caderno">
                    <span>Virar a página</span>
                    <Plus size={15} />
                  </button>
                )
              )}
            </nav>
          </footer>

          {!clean && <RelationsPanel entity={ref} text={item.content} />}
        </div>
      </article>
      {history && <HistoryDialog itemId={item.id} current={item} flush={flush} onRestored={onRestored} onClose={() => setHistory(false)} />}
    </PageFrame>
  );
}

function SerifTitle({ value, icon, onChange }: { value: string; icon: string | null; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <div className="nb-title-row">
      {icon && <span className="nb-title-icon">{icon}</span>}
      <textarea
        ref={ref}
        className="page-title nb-title"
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
    </div>
  );
}

function BookmarkLabel({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => text.trim() !== value && onCommit(text);
  return (
    <input
      className="input bare"
      placeholder="Rótulo opcional (ex.: retomar aqui)"
      maxLength={60}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
    />
  );
}
