import { ReactNode, useState } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router-dom";
import { Archive, ArchiveRestore, ArrowLeft, ArrowRight, Feather, MoreHorizontal, NotebookPen, Pencil, Plus, Star, Target, Trash2, X } from "lucide-react";
import { areaByKey } from "../../config/areas";
import { NOTES_TABS } from "../../config/tabs";
import { setArchived } from "../../db/repositories/items";
import { deleteExcerpt, listFlorilegium } from "../../db/repositories/florilegium";
import { getWordGoal, setWordGoal, writingStats } from "../../db/repositories/notebooks";
import { today } from "../../lib/dates";
import {
  createPage,
  deleteNotebook,
  listArchivedPages,
  listBookmarks,
  listFavoritePages,
  listNotebooks,
  listRecentPages,
  loosePagesCount,
  Notebook,
  PageRefWithNotebook,
  reorderNotebooks,
  setNotebookArchived,
} from "../../db/repositories/notebooks";
import { useQuery } from "../../hooks/useQuery";
import { relativeTime, excerpt } from "../../lib/text";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { useMenu } from "../../components/ui/Menu";
import { Empty } from "../../components/ui/States";
import { notebookPath, NotebookCover, NotebookDialog, NotesSearch, pageLabel, Ribbon } from "./shared";

const TABS = NOTES_TABS;

/**
 * Anotações: um caderno pessoal. A estante mostra os cadernos; cada caderno tem índice,
 * páginas numeradas e marcadores; as páginas se escrevem em tipografia serifada.
 */
export function NotesPage() {
  const area = areaByKey("anotacoes")!;
  const { tab = "cadernos" } = useParams();
  const navigate = useNavigate();
  const { fail, prompt } = useFeedback();
  const [creating, setCreating] = useState(false);
  const { data: stats } = useQuery(() => writingStats(today()), [], ["items"]);
  const { data: goal } = useQuery(getWordGoal, [], ["settings"]);
  const [searching, setSearching] = useState(false);
  const current = TABS.find(([k]) => k === tab) ?? TABS[0];
  const { data: notebooks = [] } = useQuery(() => listNotebooks(), [], ["items", "categories"]);
  const { data: loose = 0 } = useQuery(loosePagesCount, [], ["items"]);
  const pages = notebooks.reduce((n, b) => n + b.pageCount, 0) + loose;
  const marks = notebooks.reduce((n, b) => n + b.bookmarkCount, 0);

  const quickPage = () => createPage(null).then((i) => navigate(`/item/${i.id}`), fail);

  let body: ReactNode;
  switch (current[0]) {
    case "marcadores":
      body = <BookmarksView />;
      break;
    case "favoritas":
      body = <FavoritesView />;
      break;
    case "arquivo":
      body = <ArchiveView />;
      break;
    case "florilegio":
      body = <FlorilegiumView />;
      break;
    default:
      body = <ShelfView notebooks={notebooks} loose={loose} onCreate={() => setCreating(true)} />;
  }

  return (
    <PageFrame
      crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} />, to: "/anotacoes" }, { label: current[1] }]}
      actions={
        <>
          <button className="btn small ghost" onClick={quickPage} title="Página avulsa, fora de qualquer caderno (Ctrl+Shift+N)">
            <Feather /> Folha solta
          </button>
          <button className="btn small primary" onClick={() => setCreating(true)}>
            <Plus /> Novo caderno
          </button>
        </>
      }
    >
      <div className="page notes-area">
        <AreaHeader
          area={area}
          strip={current[0] !== "cadernos"}
          wide
          meta={
            <>
              <div className="meta-label">
                <NotebookPen /> Escrito
              </div>
              <div className="meta-value muted">
                {pages === 0
                  ? "nenhuma página escrita ainda"
                  : `${notebooks.length} ${notebooks.length === 1 ? "caderno" : "cadernos"} · ${pages} ${pages === 1 ? "página" : "páginas"}${marks ? ` · ${marks} ${marks === 1 ? "marcador" : "marcadores"}` : ""}`}
              </div>
              <div className="meta-label">
                <Target /> Hoje
              </div>
              <div className="meta-value muted">
                {stats ? `${stats.today} ${stats.today === 1 ? "palavra nova" : "palavras novas"}` : "…"}
                {goal ? ` de ${goal}` : ""}
                {stats && stats.streak > 0 ? ` · ${stats.streak} ${stats.streak === 1 ? "dia" : "dias"} seguidos escrevendo` : ""}
                {" · "}
                <button
                  className="link small"
                  onClick={async () => {
                    const v = await prompt("Meta diária de palavras (vazio para não ter meta)", goal ? String(goal) : "", "Ex.: 500");
                    if (v === null) return;
                    setWordGoal(v.trim() ? Math.trunc(Number(v.replace(/\D/g, ""))) : null).catch(fail);
                  }}
                >
                  {goal ? "mudar a meta" : "definir uma meta"}
                </button>
              </div>
            </>
          }
        >
          <NotesSearch placeholder="Buscar no texto de todos os cadernos…" onActive={setSearching} />
          {!searching && (
            <>
              <nav className="mc-tabs" aria-label="Seções das Anotações">
                {TABS.map(([k, label]) => (
                  <NavLink key={k} to={`/anotacoes/${k}`} className={() => `mc-tab ${current[0] === k ? "on" : ""}`}>
                    {label}
                  </NavLink>
                ))}
              </nav>
              {body}
            </>
          )}
        </AreaHeader>
      </div>
      {creating && <NotebookDialog onClose={() => setCreating(false)} onSaved={(id) => navigate(notebookPath(id))} />}
    </PageFrame>
  );
}

/* ───────────── Florilégio ───────────── */

function FlorilegiumView() {
  const { fail } = useFeedback();
  const { data: list = [] } = useQuery(listFlorilegium, [], ["items", "knowledge"]);
  if (!list.length)
    return (
      <Empty title="O florilégio está vazio." mark="❦" vignette={{ cover: "anotacoes", at: [35, 45] }}>
        <p className="muted small">
          Numa página do caderno ou da Lectio, selecione um trecho e use a flor na barra de formatação. As citações do Conhecimento também entram aqui.
        </p>
      </Empty>
    );
  return (
    <div className="florilegium">
      <p className="muted small">
        {list.length} {list.length === 1 ? "trecho" : "trechos"}. A folha do dia mostra um deles por dia.
      </p>
      {list.map((x) => (
        <figure key={x.key} className="flori">
          <blockquote>{x.text}</blockquote>
          <figcaption>
            {x.sourceId ? <Link to={`/item/${x.sourceId}`}>{x.source || "Sem título"}</Link> : x.source}
            <span className="faint"> · {x.kind === "quote" ? "citação do Conhecimento" : "trecho guardado"}</span>
            {x.kind === "excerpt" && (
              <button className="icon-btn small" title="Tirar do florilégio" onClick={() => deleteExcerpt(x.key.slice(2)).catch(fail)}>
                <X />
              </button>
            )}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

/* ───────────── Estante ───────────── */

function ShelfView({ notebooks, loose, onCreate }: { notebooks: Notebook[]; loose: number; onCreate: () => void }) {
  const navigate = useNavigate();
  const { fail, confirm, toast } = useFeedback();
  const [openMenu, menu] = useMenu();
  const [editing, setEditing] = useState<Notebook | null>(null);
  const { data: recent = [] } = useQuery(() => listRecentPages(6), [], ["items"]);

  const move = (idx: number, delta: number) => {
    const ids = notebooks.map((n) => n.id);
    const j = idx + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    reorderNotebooks(ids).catch(fail);
  };

  const entries = (n: Notebook, idx: number) => [
    { label: "Editar caderno", icon: Pencil, onSelect: () => setEditing(n) },
    { label: "Mover para a esquerda", icon: ArrowLeft, hidden: idx === 0, onSelect: () => move(idx, -1) },
    { label: "Mover para a direita", icon: ArrowRight, hidden: idx === notebooks.length - 1, onSelect: () => move(idx, 1) },
    "sep" as const,
    {
      label: "Arquivar caderno",
      icon: Archive,
      onSelect: () => setNotebookArchived(n.id, true).then(() => toast(`“${n.name}” foi para o Arquivo.`, "ok"), fail),
    },
    {
      label: "Excluir caderno",
      icon: Trash2,
      danger: true,
      onSelect: async () => {
        const ok = await confirm({
          title: `Excluir o caderno “${n.name}”?`,
          body: n.pageCount ? `${n.pageCount === 1 ? "A página não é apagada: vira folha solta" : `As ${n.pageCount} páginas não são apagadas: viram folhas soltas`}. Prefira arquivar se quiser só tirá-lo da estante.` : "O caderno está vazio.",
          confirmLabel: "Excluir",
          danger: true,
        });
        if (ok) await deleteNotebook(n.id).catch(fail);
      },
    },
  ];

  return (
    <>
      <div className="nb-shelf">
        {notebooks.map((n, idx) => (
          <span key={n.id} className="card-wrap">
          <button
            className="nb-card"
            onClick={() => navigate(notebookPath(n.id))}
            onContextMenu={(e) => openMenu(e, entries(n, idx))}
            title={n.description || n.name}
          >
            <NotebookCover id={n.id} cover={n.cover} name={n.name} />
            <span className="nb-card-body">
              <span className="nb-card-name">{n.name}</span>
              <span className="nb-card-meta">
                {n.pageCount === 0 ? "em branco" : `${n.pageCount} ${n.pageCount === 1 ? "página" : "páginas"}`}
                {n.bookmarkCount > 0 && ` · ${n.bookmarkCount} ${n.bookmarkCount === 1 ? "marcador" : "marcadores"}`}
              </span>
              {n.pageCount > 0 && n.lastEditedAt && <span className="nb-card-meta faint">{relativeTime(n.lastEditedAt)}</span>}
            </span>
          </button>
          <button className="icon-btn small card-more" aria-label={`Ações do caderno ${n.name}`} onClick={(e) => openMenu(e, entries(n, idx))}>
            <MoreHorizontal />
          </button>
          </span>
        ))}
        {loose > 0 && (
          <button className="nb-card loose" onClick={() => navigate(notebookPath(null))} title="Páginas que não estão em nenhum caderno">
            <div className="nb-card-cover loose-sheets">
              <span />
              <span />
              <span />
            </div>
            <span className="nb-card-body">
              <span className="nb-card-name">Folhas soltas</span>
              <span className="nb-card-meta">
                {loose} {loose === 1 ? "página" : "páginas"}
              </span>
            </span>
          </button>
        )}
        <button className="nb-card new" onClick={onCreate}>
          <div className="nb-card-cover">
            <Plus size={22} />
          </div>
          <span className="nb-card-body">
            <span className="nb-card-name">Novo caderno</span>
          </span>
        </button>
      </div>
      <p className="faint small" style={{ marginTop: 8 }}>
        Use “⋯” (ou o botão direito) num caderno para editar, reordenar, arquivar ou excluir.
      </p>

      {recent.length > 0 && (
        <>
          <h2 className="nb-section">Escritas recentemente</h2>
          <PageRefList pages={recent} showExcerpt />
        </>
      )}
      {menu}
      {editing && <NotebookDialog notebook={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

/** Lista de páginas de cadernos diversos (recentes, marcadores, favoritas). */
function PageRefList({ pages, showExcerpt, showRibbon }: { pages: PageRefWithNotebook[]; showExcerpt?: boolean; showRibbon?: boolean }) {
  const navigate = useNavigate();
  return (
    <div className="nb-reflist">
      {pages.map((p) => (
        <button key={p.id} className="nb-ref" onClick={() => navigate(`/item/${p.id}`)}>
          <span className="nb-ref-main">
            <span className="nb-ref-title">
              {showRibbon && <Ribbon label={p.bookmark} />}
              {p.title || "Sem título"}
            </span>
            {showExcerpt && p.content && <span className="nb-ref-excerpt">{excerpt(p.content, 140)}</span>}
          </span>
          <span className="nb-ref-where">
            {p.notebookName ?? "Folhas soltas"} · {p.folio ? `p. ${p.folio}` : pageLabel(p.number)}
          </span>
        </button>
      ))}
    </div>
  );
}

function BookmarksView() {
  const { data: marks = [] } = useQuery(listBookmarks, [], ["items", "categories"]);
  if (marks.length === 0)
    return (
      <Empty title="Nenhum marcador.">
        <p className="muted small">Numa página, use o ícone de marcador para guardar o lugar, com um rótulo opcional.</p>
      </Empty>
    );
  return <PageRefList pages={marks} showRibbon />;
}

function FavoritesView() {
  const { data: favs = [] } = useQuery(listFavoritePages, [], ["items", "categories"]);
  if (favs.length === 0)
    return (
      <Empty title="Nenhuma página favorita." mark="☆">
        <p className="muted small">
          Use a estrela <Star size={12} style={{ verticalAlign: -1 }} /> no topo de uma página.
        </p>
      </Empty>
    );
  return <PageRefList pages={favs} showExcerpt />;
}

function ArchiveView() {
  const navigate = useNavigate();
  const { fail, confirm } = useFeedback();
  const { data: books = [] } = useQuery(() => listNotebooks({ archived: true }), [], ["items", "categories"]);
  const { data: pages = [] } = useQuery(listArchivedPages, [], ["items", "categories"]);
  if (books.length === 0 && pages.length === 0) return <Empty title="Arquivo vazio.">Cadernos e páginas arquivados aparecem aqui e podem ser restaurados.</Empty>;
  return (
    <>
      {books.length > 0 && (
        <>
          <h2 className="nb-section">Cadernos arquivados</h2>
          {books.map((b) => (
            <div key={b.id} className="ledger-row">
              <button className="t link-plain serif-inline" onClick={() => navigate(notebookPath(b.id))}>
                {b.name}
              </button>
              <span className="muted small">
                {b.pageCount} {b.pageCount === 1 ? "página" : "páginas"}
              </span>
              <button className="btn small ghost" onClick={() => setNotebookArchived(b.id, false).catch(fail)}>
                <ArchiveRestore /> Restaurar
              </button>
              <button
                className="icon-btn small"
                title="Excluir caderno (as páginas viram folhas soltas)"
                onClick={async () => {
                  if (await confirm({ title: `Excluir o caderno “${b.name}”?`, body: "As páginas não são apagadas: viram folhas soltas.", confirmLabel: "Excluir", danger: true }))
                    await deleteNotebook(b.id).catch(fail);
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </>
      )}
      {pages.length > 0 && (
        <>
          <h2 className="nb-section">Páginas arquivadas</h2>
          {pages.map((p) => (
            <div key={p.id} className="ledger-row">
              <button className="t link-plain serif-inline" onClick={() => navigate(`/item/${p.id}`)}>
                {p.title || "Sem título"}
              </button>
              <span className="muted small">
                {p.notebookName ?? "Folhas soltas"} · {p.archivedAt ? relativeTime(p.archivedAt) : ""}
              </span>
              <button className="btn small ghost" onClick={() => setArchived(p.id, false).catch(fail)} title="Volta ao seu lugar no caderno">
                <ArchiveRestore /> Restaurar
              </button>
            </div>
          ))}
        </>
      )}
    </>
  );
}
