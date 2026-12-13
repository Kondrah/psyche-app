import { useNavigate } from "react-router-dom";
import { ArrowLeftRight } from "lucide-react";
import { READING_LABEL, typeDef, UNDERSTANDING_LABEL } from "../../content/knowledge";
import { graphData, KnRecord, listAreas, listRecords } from "../../db/repositories/knowledge";
import { useQuery } from "../../hooks/useQuery";
import { boughtNotRead } from "../../db/repositories/links";
import { formatMoney } from "../../lib/money";
import { formatShortDate, isoToLocalDate } from "../../lib/dates";
import { Empty } from "../../components/ui/States";
import { useKnowledgeMenus } from "./useKnowledgeMenus";

/**
 * Exploração intelectual: tudo aqui é derivado dos registros do usuário. Perguntas em aberto,
 * conceitos por compreender, leituras pendentes, o que foi marcado para aprofundar, ligações entre
 * disciplinas diferentes e o que entrou por último.
 */
export function ExplorationView() {
  const navigate = useNavigate();
  const { menu, recordMenu } = useKnowledgeMenus();
  const { data: records = [] } = useQuery(() => listRecords(), [], ["knowledge", "items"]);
  const { data: areas = [] } = useQuery(listAreas, [], ["knowledge", "categories"]);
  const { data: graph } = useQuery(graphData, [], ["knowledge", "relations", "items"]);
  const { data: bought = [] } = useQuery(boughtNotRead, [], ["knowledge", "items", "relations", "finance"]);
  const byId = new Map(records.map((r) => [r.id, r]));
  const areaName = (id: string | null) => areas.find((a) => a.id === id)?.name ?? "sem área";

  const questions = records.filter((r) => r.type === "question" && r.meta.question !== "answered");
  const toUnderstand = records.filter((r) => r.meta.understanding === "unclear" || r.meta.understanding === "partial");
  const pending = records.filter((r) => ["to_read", "reading", "paused"].includes(r.meta.reading));
  const deepen = records.filter((r) => r.meta.deepen);
  const recent = [...records].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8);
  const cross = (graph?.edges ?? [])
    .map((e) => [byId.get(e.a), byId.get(e.b)] as const)
    .filter((p): p is readonly [KnRecord, KnRecord] => !!p[0] && !!p[1] && !!p[0].categoryId && !!p[1].categoryId && p[0].categoryId !== p[1].categoryId);

  const row = (r: KnRecord, aside?: string) => (
    <button key={r.id} className="ledger-row" onClick={() => navigate(`/item/${r.id}`)} onContextMenu={(e) => recordMenu(e, r)}>
      <span className="kn-type-dot" data-type={r.type} />
      <span className="t serif-inline">{r.title || "Sem título"}</span>
      <span className="muted small">{aside ?? typeDef(r.type).label.toLowerCase()}</span>
    </button>
  );

  const panel = (title: string, list: KnRecord[], empty: string, aside?: (r: KnRecord) => string) => (
    <section className="mc-panel">
      <header>
        <h3>{title}</h3>
        <span className="muted small">{list.length || ""}</span>
      </header>
      {list.length === 0 ? <Empty inline>{empty}</Empty> : list.slice(0, 12).map((r) => row(r, aside?.(r)))}
    </section>
  );

  return (
    <div className="mc-grid">
      {menu}
      {panel("Perguntas em aberto", questions, "Registre perguntas (tipo Pergunta) para acompanhar o que ainda busca resposta.")}
      {panel("Conceitos a compreender", toUnderstand, "Marque a compreensão de conceitos e teorias na ficha do registro.", (r) => UNDERSTANDING_LABEL[r.meta.understanding].toLowerCase())}
      {panel("Leituras pendentes", pending, "Livros e artigos marcados como “quero ler”, “lendo” ou “pausado” aparecem aqui.", (r) => READING_LABEL[r.meta.reading].toLowerCase())}
      {panel("A aprofundar", deepen, "Use “Marcar para aprofundar” em qualquer registro.")}
      <section className="mc-panel">
        <header>
          <h3>Comprados e não lidos</h3>
          <span className="muted small">{bought.length ? formatMoney(bought.reduce((a, b) => a + b.cost, 0)) : ""}</span>
        </header>
        {bought.length === 0 ? (
          <Empty inline>Livros com a compra ligada (na ficha, “Ligar compra do Tesouro”) e ainda não lidos aparecem aqui: um lembrete gentil antes da próxima compra.</Empty>
        ) : (
          bought.map((b) => (
            <button key={b.id} className="ledger-row" onClick={() => navigate(`/item/${b.id}`)}>
              <span className="t serif-inline">{b.title || "Sem título"}</span>
              <span className="amount">{formatMoney(b.cost)}</span>
            </button>
          ))
        )}
      </section>
      <section className="mc-panel span-2">
        <header>
          <h3>Conexões entre disciplinas</h3>
          <span className="muted small">registros relacionados que pertencem a áreas diferentes</span>
        </header>
        {cross.length === 0 ? (
          <Empty inline>Relacione registros de áreas diferentes (painel de relações ou links [[ ]] no texto) para vê-los aqui.</Empty>
        ) : (
          cross.slice(0, 16).map(([a, b]) => (
            <div key={`${a.id}${b.id}`} className="ledger-row static cross-row">
              <button className="link-plain serif-inline" onClick={() => navigate(`/item/${a.id}`)}>
                {a.title || "Sem título"}
              </button>
              <span className="muted small">{areaName(a.categoryId)}</span>
              <ArrowLeftRight size={12} className="faint" />
              <button className="link-plain serif-inline" onClick={() => navigate(`/item/${b.id}`)}>
                {b.title || "Sem título"}
              </button>
              <span className="muted small">{areaName(b.categoryId)}</span>
            </div>
          ))
        )}
      </section>
      <section className="mc-panel span-2">
        <header>
          <h3>Entraram por último</h3>
        </header>
        {recent.length === 0 ? (
          <Empty inline>A biblioteca ainda não tem registros.</Empty>
        ) : (
          recent.map((r) => row(r, `${typeDef(r.type).label.toLowerCase()} · ${formatShortDate(isoToLocalDate(r.createdAt))}`))
        )}
      </section>
    </div>
  );
}
