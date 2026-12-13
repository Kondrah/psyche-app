import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { NOTE_TEMPLATES } from "../../content/noteTemplates";
import { notebookMarkdown } from "../../lib/text";
import { fileSlug } from "../../lib/csv";
import { native } from "../../services/native";
import { FileDown, Printer, LayoutTemplate, Archive, ArchiveRestore, ArrowDown, ArrowUp, Bookmark, FolderInput, MoreHorizontal, Pencil, Pin, Plus, Star, Trash2 } from "lucide-react";
import { areaByKey } from "../../config/areas";
import { setArchived, updateItem } from "../../db/repositories/items";
import {
  createPage,
  deleteNotebook,
  getNotebook,
  listNotebooks,
  listPages,
  movePage,
  movePageTo,
  NotePage,
  setBookmark,
  setNotebookArchived,
} from "../../db/repositories/notebooks";
import { useQuery } from "../../hooks/useQuery";
import { formatShortDate, isoToLocalDate } from "../../lib/dates";
import { relativeTime, wordCount } from "../../lib/text";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaIcon } from "../../components/ui/Icon";
import { MenuEntry, useMenu } from "../../components/ui/Menu";
import { Empty, ErrorBox, Loading } from "../../components/ui/States";
import { resolveCover } from "../../components/page/Cover";
import { LOOSE, NotebookDialog, NotesSearch, Ribbon } from "./shared";

/**
 * Um caderno aberto: folha de rosto (nome, descrição, números) e o índice, com as páginas
 * numeradas na ordem do caderno, fixadas no alto e marcadores visíveis.
 */
export function NotebookView() {
  const { id: param = LOOSE } = useParams();
  const id = param === LOOSE ? null : param;
  const area = areaByKey("anotacoes")!;
  const navigate = useNavigate();
  const { fail, confirm, toast, prompt } = useFeedback();
  const [openMenu, menu] = useMenu();
  const [editing, setEditing] = useState(false);
  const [searching, setSearching] = useState(false);
  const nbQ = useQuery(async () => (id ? getNotebook(id) : null), [id], ["items", "categories"]);
  const notebook = nbQ.data ?? null;
  const pagesQ = useQuery(() => listPages(id), [id], ["items"]);
  const pages = pagesQ.data ?? [];
  const { data: others = [] } = useQuery(() => listNotebooks(), [], ["categories", "items"]);

  if (id && nbQ.loading && !notebook) return <PageFrame crumbs={[{ label: "…" }]}><div className="page-body"><Loading /></div></PageFrame>;
  if (id && !nbQ.loading && !notebook)
    return (
      <PageFrame crumbs={[{ label: area.label, to: "/anotacoes" }, { label: "Caderno não encontrado" }]}>
        <div className="page-body">
          <ErrorBox error="Este caderno não existe mais (pode ter sido excluído). As páginas dele estão em Folhas soltas." />
        </div>
      </PageFrame>
    );

  const name = notebook?.name ?? "Folhas soltas";
  const pinned = pages.filter((p) => p.pinned);
  const words = pages.reduce((n, p) => n + wordCount(`${p.title} ${p.content}`), 0);
  const cover = resolveCover(notebook?.cover);

  const newPage = (after?: string) => createPage(id, { after }).then((i) => navigate(`/item/${i.id}`), fail);

  const editBookmark = async (p: NotePage) => {
    const label = await prompt("Rótulo do marcador (opcional)", p.bookmark ?? "", "ex.: retomar aqui, definição de ato…");
    if (label === null) return;
    await setBookmark(p.id, label).catch(fail);
  };

  const pageEntries = (p: NotePage, idx: number): MenuEntry[] => [
    { label: "Nova página depois desta", icon: Plus, onSelect: () => newPage(p.id) },
    "sep",
    { label: "Subir", icon: ArrowUp, hidden: idx === 0, onSelect: () => movePage(p.id, "up").catch(fail) },
    { label: "Descer", icon: ArrowDown, hidden: idx === pages.length - 1, onSelect: () => movePage(p.id, "down").catch(fail) },
    "sep",
    { label: p.bookmark === null ? "Pôr marcador" : "Editar marcador", icon: Bookmark, onSelect: () => editBookmark(p) },
    { label: "Tirar marcador", icon: Bookmark, hidden: p.bookmark === null, onSelect: () => setBookmark(p.id, null).catch(fail) },
    { label: p.pinned ? "Desafixar" : "Fixar no alto do índice", icon: Pin, onSelect: () => updateItem(p.id, { pinned: !p.pinned }).catch(fail) },
    { label: p.favorite ? "Remover das favoritas" : "Favoritar", icon: Star, onSelect: () => updateItem(p.id, { favorite: !p.favorite }).catch(fail) },
    "sep",
    ...[...others.filter((o) => o.id !== id).map((o) => ({ id: o.id as string | null, name: o.name })), ...(id ? [{ id: null, name: "Folhas soltas" }] : [])].map(
      (o): MenuEntry => ({
        label: `Mover para ${o.name}`,
        icon: FolderInput,
        onSelect: () => movePageTo(p.id, o.id).then(() => toast(`Página movida para ${o.name} (no fim do caderno).`, "ok"), fail),
      }),
    ),
    "sep",
    { label: "Arquivar página", icon: Archive, onSelect: () =>
        setArchived(p.id, true).then(
          () => toast("Página arquivada.", "ok", { label: "Desfazer", run: () => setArchived(p.id, false).catch(fail) }),
          fail,
        ),
    },
  ];

  const notebookEntries = (): MenuEntry[] =>
    notebook
      ? [
          { label: "Editar caderno", icon: Pencil, onSelect: () => setEditing(true) },
          {
            label: "Exportar em Markdown",
            icon: FileDown,
            onSelect: async () => {
              const md = notebookMarkdown(notebook, await listPages(notebook.id));
              const saved = await native.saveTextFile(`${fileSlug(notebook.name)}.md`, md, "Markdown", "md").catch(fail);
              if (saved) toast("Caderno exportado em Markdown.", "ok");
            },
          },
          { label: "Imprimir ou salvar em PDF", icon: Printer, onSelect: () => navigate(`/anotacoes/caderno/${notebook.id}/imprimir`) },
          notebook.archivedAt
            ? { label: "Restaurar do arquivo", icon: ArchiveRestore, onSelect: () => setNotebookArchived(notebook.id, false).catch(fail) }
            : {
                label: "Arquivar caderno",
                icon: Archive,
                onSelect: () => setNotebookArchived(notebook.id, true).then(() => (toast(`“${name}” foi para o Arquivo.`, "ok"), navigate("/anotacoes")), fail),
              },
          {
            label: "Excluir caderno",
            icon: Trash2,
            danger: true,
            onSelect: async () => {
              const ok = await confirm({
                title: `Excluir o caderno “${name}”?`,
                body: pages.length ? `${pages.length === 1 ? "A página não é apagada: vira folha solta" : `As ${pages.length} páginas não são apagadas: viram folhas soltas`}.` : "O caderno está vazio.",
                confirmLabel: "Excluir",
                danger: true,
              });
              if (ok) await deleteNotebook(notebook.id).then(() => navigate("/anotacoes"), fail);
            },
          },
        ]
      : [];

  const row = (p: NotePage, idx: number, key: string) => (
    <div key={key} className="nb-index-row" onContextMenu={(e) => openMenu(e, pageEntries(p, idx))}>
      <button className="nb-index-link" onClick={() => navigate(`/item/${p.id}`)}>
        <span className="nb-index-title">
          <Ribbon label={p.bookmark} />
          {p.title || <span className="faint">Sem título</span>}
          {p.favorite && <Star size={11} className="nb-fav" fill="currentColor" />}
        </span>
        <span className="nb-leader" aria-hidden />
        <span className="nb-index-num">{p.folio}</span>
      </button>
      <span className="nb-index-tools">
        <button className="icon-btn small" title="Subir" disabled={idx === 0} onClick={() => movePage(p.id, "up").catch(fail)}>
          <ArrowUp />
        </button>
        <button className="icon-btn small" title="Descer" disabled={idx === pages.length - 1} onClick={() => movePage(p.id, "down").catch(fail)}>
          <ArrowDown />
        </button>
        <button className="icon-btn small" title="Mais ações" onClick={(e) => openMenu(e, pageEntries(p, idx))}>
          <MoreHorizontal />
        </button>
      </span>
    </div>
  );

  return (
    <PageFrame
      crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} />, to: "/anotacoes" }, { label: name }]}
      actions={
        <>
          <button className="btn small primary" onClick={() => newPage()}>
            <Plus /> Nova página
          </button>
          <button
            className="btn small ghost"
            title="Nova página a partir de um modelo"
            onClick={(e) =>
              openMenu(
                e,
                NOTE_TEMPLATES.map((t) => ({
                  label: t.label,
                  icon: LayoutTemplate,
                  onSelect: () => createPage(id, { title: t.title, content: t.content }).then((i) => navigate(`/item/${i.id}`), fail),
                })),
              )
            }
          >
            <LayoutTemplate /> Modelo
          </button>
          {notebook && (
            <button className="icon-btn" title="Ações do caderno" onClick={(e) => openMenu(e, notebookEntries())}>
              <MoreHorizontal />
            </button>
          )}
          {menu}
        </>
      }
    >
      <div className="page notebook-view">
        {cover && (
          <div className="nb-band">
            <img src={cover} alt="" />
          </div>
        )}
        <div className="page-body">
          <header className="nb-titlepage">
            <h1 className="nb-name">{name}</h1>
            {notebook?.description && <p className="nb-desc">{notebook.description}</p>}
            {!notebook && <p className="nb-desc">Páginas que não estão em nenhum caderno. Mova-as para um caderno pelo menu de cada página.</p>}
            <p className="nb-facts">
              {pages.length === 0
                ? "em branco"
                : `${pages.length} ${pages.length === 1 ? "página" : "páginas"} · ${words} ${words === 1 ? "palavra" : "palavras"} · última escrita ${relativeTime(pages.reduce((a, p) => (p.updatedAt > a ? p.updatedAt : a), pages[0].updatedAt))}`}
              {notebook?.archivedAt && ` · arquivado em ${formatShortDate(isoToLocalDate(notebook.archivedAt))}`}
            </p>
          </header>

          {pages.length > 0 && <NotesSearch scope={id} placeholder={`Buscar em “${name}”…`} onActive={setSearching} />}

          {pagesQ.error && <ErrorBox error={pagesQ.error} onRetry={pagesQ.reload} />}
          {!searching && pages.length === 0 && !pagesQ.loading && (
            <Empty title="Caderno em branco." mark="¶" vignette={{ cover: "anotacoes" }}>
              <p className="muted small">Toda obra começa por uma primeira página, por mais simples que seja.</p>
              <button className="btn" style={{ marginTop: 12 }} onClick={() => newPage()}>
                <Plus /> Escrever a primeira página
              </button>
            </Empty>
          )}
          {!searching && pinned.length > 0 && (
            <section className="nb-index">
              <h2 className="nb-index-head">Fixadas</h2>
              {pinned.map((p) => (
                row(p, pages.indexOf(p), `pin-${p.id}`)
              ))}
            </section>
          )}
          {!searching && pages.length > 0 && (
            <section className="nb-index">
              <h2 className="nb-index-head">Índice</h2>
              {pages.map((p, idx) => (
                row(p, idx, p.id)
              ))}
              <button className="nb-index-add" onClick={() => newPage()}>
                <Plus size={14} /> Nova página
              </button>
            </section>
          )}
        </div>
      </div>
      {editing && notebook && <NotebookDialog notebook={notebook} onClose={() => setEditing(false)} />}
    </PageFrame>
  );
}
