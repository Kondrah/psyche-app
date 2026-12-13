import { ReactNode, useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { BookMarked, Highlighter, Plus } from "lucide-react";
import { areaByKey } from "../../config/areas";
import { KNOWLEDGE_TABS } from "../../config/tabs";
import { RECORD_TYPES, RecordType } from "../../content/knowledge";
import { createRecord, listRecords } from "../../db/repositories/knowledge";
import { useQuery } from "../../hooks/useQuery";
import { useFeedback } from "../../state/feedback";
import { PageFrame } from "../../components/layout/PageFrame";
import { AreaHeader } from "../../components/page/AreaHeader";
import { AreaIcon } from "../../components/ui/Icon";
import { useMenu } from "../../components/ui/Menu";
import { LibraryView } from "./LibraryView";
import { ExplorationView } from "./ExplorationView";
import { CollectionsView } from "./CollectionsView";
import { GraphView } from "./GraphView";
import { AreasView } from "./AreasView";
import { ReadingView } from "./ReadingView";
import { ImportHighlights } from "./ImportHighlights";

const TABS = KNOWLEDGE_TABS;

/** Abre o menu de tipos e cria o registro escolhido já na área indicada. */
export function useNewRecord() {
  const navigate = useNavigate();
  const { fail } = useFeedback();
  const [openMenu, menu] = useMenu();
  const create = (type: RecordType, areaId: string | null = null) =>
    createRecord(type, { areaId }).then((i) => navigate(`/item/${i.id}`), fail);
  const open = (e: React.MouseEvent, areaId: string | null = null) =>
    openMenu(
      e,
      RECORD_TYPES.map((t) => ({ label: t.label, onSelect: () => create(t.key, areaId) })),
    );
  return { open, create, menu };
}

/**
 * Conhecimento: uma biblioteca intelectual pessoal. Começa com a estrutura (artes liberais e
 * áreas que o usuário escolher), mas sem conteúdo: cada obra, conceito e nota é do usuário.
 */
export function KnowledgePage() {
  const area = areaByKey("conhecimento")!;
  const { tab = "biblioteca" } = useParams();
  const { open, menu } = useNewRecord();
  const [importing, setImporting] = useState(false);
  const { data: records = [] } = useQuery(() => listRecords(), [], ["knowledge", "items"]);
  const current = TABS.find(([k]) => k === tab) ?? TABS[0];
  const counts = RECORD_TYPES.map((t) => {
    const n = records.filter((r) => r.type === t.key).length;
    return [n === 1 ? t.label : t.plural, n] as const;
  }).filter(([, n]) => n > 0);

  let body: ReactNode;
  switch (current[0]) {
    case "leituras":
      body = <ReadingView />;
      break;
    case "exploracao":
      body = <ExplorationView />;
      break;
    case "colecoes":
      body = <CollectionsView />;
      break;
    case "grafo":
      body = <GraphView />;
      break;
    case "areas":
      body = <AreasView />;
      break;
    default:
      body = <LibraryView />;
  }

  return (
    <PageFrame
      crumbs={[{ label: area.label, icon: <AreaIcon name={area.icon} size={15} />, to: "/conhecimento" }, { label: current[1] }]}
      actions={
        <>
          <button className="btn small ghost" onClick={() => setImporting(true)} title="Kindle (My Clippings.txt) ou trechos colados">
            <Highlighter /> Importar destaques
          </button>
          <button className="btn small primary" onClick={(e) => open(e)}>
            <Plus /> Novo registro
          </button>
          {menu}
          {importing && <ImportHighlights onClose={() => setImporting(false)} />}
        </>
      }
    >
      <div className="page knowledge-area">
        <AreaHeader
          area={area}
          strip={current[0] !== "biblioteca"}
          wide
          meta={
            <>
              <div className="meta-label">
                <BookMarked /> Acervo
              </div>
              <div className="meta-value muted">
                {records.length === 0 ? "biblioteca vazia, à espera do primeiro registro" : counts.map(([l, n]) => `${n} ${l.toLowerCase()}`).join(" · ")}
              </div>
            </>
          }
        >
          <nav className="mc-tabs" aria-label="Seções do Conhecimento">
            {TABS.map(([k, label]) => (
              <NavLink key={k} to={`/conhecimento/${k}`} className={() => `mc-tab ${current[0] === k ? "on" : ""}`}>
                {label}
              </NavLink>
            ))}
          </nav>
          {body}
        </AreaHeader>
      </div>
    </PageFrame>
  );
}
